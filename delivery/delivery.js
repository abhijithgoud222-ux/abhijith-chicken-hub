import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://qgrsxemkkqjrtewxobqt.supabase.co";
const SUPABASE_KEY = "sb_publishable_O3bV2fyqcnZMW9m5xcwtLQ_EhNkluJy";

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

const $ = id => document.getElementById(id);

let agent = null;
let gpsWatch = null;
let gpsBusy = false;
let currentOrders = [];
let isOnline = false;
let pageBusy = false;
let autoAssignBusy = false;
let orderPollTimer = null;
let autoAssignTimer = null;
let realtimeChannel = null;
let oldOrdersDateMode = "today";

function say(id, msg) {
  const el = $(id);
  if (el) el.textContent = msg || "";
}

function setBusy(btn, busy, label) {
  if (!btn) return;
  btn.disabled = busy;

  if (busy && label) {
    if (!btn.dataset.oldLabel) btn.dataset.oldLabel = btn.textContent;
    btn.textContent = label;
  } else if (!busy && btn.dataset.oldLabel) {
    btn.textContent = btn.dataset.oldLabel;
    delete btn.dataset.oldLabel;
  }
}

function showDashboard(show) {
  $("loginSection").style.display = show ? "none" : "block";
  $("dashboard").style.display = show ? "block" : "none";
}

function setAvailabilityUI(value) {
  isOnline = !!value;
  $("availabilityBadge").textContent = isOnline ? "Online" : "Offline";
  $("availabilityBadge").style.background = isOnline ? "#dcfce7" : "#f1f5f9";
  $("availabilityBadge").style.color = isOnline ? "#166534" : "#475569";
  $("onlineButton").disabled = isOnline;
  $("offlineButton").disabled = !isOnline;
}

function safeMapUrl(o) {
  const lat = Number(o.latitude);
  const lon = Number(o.longitude);

  if (
    o.latitude !== null &&
    o.longitude !== null &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 && lat <= 90 &&
    lon >= -180 && lon <= 180
  ) {
    return "https://www.google.com/maps/dir/?api=1&destination=" +
      encodeURIComponent(lat + "," + lon);
  }

  if (o.maps_url) {
    try {
      const u = new URL(o.maps_url);
      if (
        u.protocol === "https:" &&
        ["google.com", "www.google.com", "maps.google.com"].includes(u.hostname)
      ) return u.href;
    } catch {}
  }

  if (o.address) {
    return "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent(o.address);
  }

  return null;
}

function normalizedStatus(status) {
  return String(status || "").trim().toLowerCase().replace(/[_-]+/g, " ");
}

function isActiveStatus(status) {
  return ["ready", "out for delivery"].includes(normalizedStatus(status));
}

function isOldStatus(status) {
  return [
    "delivered",
    "cancelled",
    "canceled",
    "failed delivery",
    "failed",
    "rejected"
  ].includes(normalizedStatus(status));
}

function formatOrderDate(value) {
  if (!value) return "తేదీ అందుబాటులో లేదు";

  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "తేదీ అందుబాటులో లేదు";

  return d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function formatOrderTime(value) {
  if (!value) return "సమయం అందుబాటులో లేదు";

  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "సమయం అందుబాటులో లేదు";

  return d.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  });
}

function timeAgo(value) {
  if (!value) return "సమయం తెలియదు";

  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "సమయం తెలియదు";

  const seconds = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));

  if (seconds < 60) return "ఇప్పుడే వచ్చింది";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + " నిమిషాల క్రితం";

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const remaining = minutes % 60;
    return remaining
      ? hours + " గంటలు " + remaining + " నిమిషాల క్రితం"
      : hours + " గంటల క్రితం";
  }

  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;

  return remainingHours
    ? days + " రోజుల " + remainingHours + " గంటల క్రితం"
    : days + " రోజుల క్రితం";
}

function updateOrderAges() {
  document.querySelectorAll("[data-order-age]").forEach(el => {
    el.textContent = "⏱️ " + timeAgo(el.dataset.orderAge);
  });
}

async function callRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);

  if (error) throw error;

  if (data && data.success === false) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

async function loadAgent(uid) {
  const { data, error } = await supabase
    .from("delivery_agents")
    .select("id,name,phone,is_active,is_available")
    .eq("user_id", uid)
    .maybeSingle();

  if (error) throw error;

  if (!data || !data.is_active) {
    throw new Error("ఈ Login‌కు Active Delivery Agent అనుమతి లేదు.");
  }

  agent = data;
  $("agentName").textContent = data.name || "Delivery Partner";
  $("agentPhone").textContent = data.phone || "";

  setAvailabilityUI(data.is_available);
  return true;
}

async function login() {
  const btn = $("loginButton");
  const email = $("email")?.value.trim() || "";
  const password = $("password")?.value || "";

  if (!email || !password) {
    say("loginMessage", "Email, Password నమోదు చేయండి.");
    return;
  }

  const withTimeout = (promise, ms, message) =>
    Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error(message)), ms)
      )
    ]);

  setBusy(btn, true, "Login అవుతోంది...");
  say("loginMessage", "Supabase Login తనిఖీ చేస్తున్నాం...");
  showDashboard(false);

  try {
    const { data, error } = await withTimeout(
      supabase.auth.signInWithPassword({ email, password }),
      20000,
      "Login సర్వర్ నుంచి 20 సెకన్లలో స్పందన రాలేదు. Internet/Supabase కనెక్షన్ తనిఖీ చేయండి."
    );

    if (error) throw error;
    if (!data?.user?.id) {
      throw new Error("Login విజయవంతమైనా User ID అందలేదు.");
    }

    say("loginMessage", "Delivery Partner వివరాలు లోడ్ చేస్తున్నాం...");

    await withTimeout(
      loadAgent(data.user.id),
      15000,
      "Delivery Agent వివరాలు లోడ్ కావడానికి ఎక్కువ సమయం పడుతోంది."
    );

    showDashboard(true);
    say("loginMessage", "");
    say("ordersMessage", "Orders లోడ్ చేస్తున్నాం...");

    await loadOrders();
    startOrderUpdates();

    if (agent?.is_available) {
      startGps();
      startAutoAssignment();
    }

    say("availabilityMessage", "Login విజయవంతమైంది.");
  } catch (e) {
    console.error("Delivery login error:", e);
    supabase.auth.signOut().catch(err =>
      console.warn("Sign out after login failure:", err)
    );
    agent = null;
    currentOrders = [];
    showDashboard(false);
    say("loginMessage", "Login విఫలమైంది: " + (e?.message || String(e)));
  } finally {
    setBusy(btn, false);
  }
}

function getOneGpsFix() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      return reject(new Error("ఈ బ్రౌజర్ GPS‌కు మద్దతు ఇవ్వదు."));
    }

    navigator.geolocation.getCurrentPosition(
      resolve,
      e => reject(new Error("GPS అనుమతి/సిగ్నల్ సమస్య: " + e.message)),
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000
      }
    );
  });
}

async function pushLocation(pos) {
  if (!agent || !isOnline || gpsBusy) return;

  gpsBusy = true;

  try {
    await callRpc("agent_update_live_location", {
      p_latitude: pos.coords.latitude,
      p_longitude: pos.coords.longitude,
      p_accuracy: pos.coords.accuracy
    });

    say(
      "locationMessage",
      "✅ Live GPS Updated · Accuracy " +
      Math.round(pos.coords.accuracy) + " m"
    );
  } catch (e) {
    say("locationMessage", "GPS Update కాలేదు: " + e.message);
  } finally {
    gpsBusy = false;
  }
}

async function startGps() {
  if (!navigator.geolocation) {
    say("locationMessage", "ఈ బ్రౌజర్ GPS‌కు మద్దతు ఇవ్వదు.");
    return;
  }

  if (!window.isSecureContext) {
    say("locationMessage", "GPS కోసం HTTPS Website అవసరం.");
    return;
  }

  if (gpsWatch !== null) return;

  gpsWatch = navigator.geolocation.watchPosition(
    pos => {
      if (isOnline) {
        pushLocation(pos);
      } else {
        say("locationMessage", "GPS Fix అందింది.");
      }
    },
    e => say("locationMessage", "GPS Error: " + e.message),
    {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 20000
    }
  );

  say("locationMessage", "GPS Permission తనిఖీ చేస్తున్నాం...");
}

function stopGps() {
  if (gpsWatch !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(gpsWatch);
  }

  gpsWatch = null;
  say("locationMessage", "GPS Tracking ఆపబడింది.");
}

async function setOnline(value) {
  if (!agent) return;

  const btn = value ? $("onlineButton") : $("offlineButton");

  setBusy(
    btn,
    true,
    value ? "Online అవుతోంది..." : "Offline అవుతోంది..."
  );

  try {
    if (value) {
      if (!window.isSecureContext) {
        throw new Error("GPS కోసం HTTPS Website అవసరం.");
      }

      await startGps();

      const fix = await getOneGpsFix();

      await callRpc("agent_set_availability", {
        p_is_available: true
      });

      setAvailabilityUI(true);

      await callRpc("agent_update_live_location", {
        p_latitude: fix.coords.latitude,
        p_longitude: fix.coords.longitude,
        p_accuracy: fix.coords.accuracy
      });

      say(
        "availabilityMessage",
        "మీరు ఇప్పుడు Online. కొత్త Orders ఆటోమేటిక్‌గా వెతుకుతాం."
      );

      await loadOrders();
      startAutoAssignment();

    } else {
      if (currentOrders.some(x => isActiveStatus(x.status) || isActiveStatus(x.order?.status))) {
        throw new Error(
          "మీకు Active Orders ఉన్నాయి. వాటిని పూర్తి చేసిన తర్వాత Offline అవ్వండి."
        );
      }

      stopAutoAssignment();

      await callRpc("agent_set_availability", {
        p_is_available: false
      });

      setAvailabilityUI(false);
      stopGps();

      say("availabilityMessage", "మీరు Offline అయ్యారు.");
    }

  } catch (e) {
    say("availabilityMessage", "సమస్య: " + e.message);
  } finally {
    setBusy(btn, false);
  }
}

async function autoAssignOnce() {
  if (!agent || !isOnline || autoAssignBusy) return;

  autoAssignBusy = true;

  try {
    const fix = await getOneGpsFix();

    await callRpc("agent_update_live_location", {
      p_latitude: fix.coords.latitude,
      p_longitude: fix.coords.longitude,
      p_accuracy: fix.coords.accuracy
    });

    const result = await callRpc("agent_assign_nearest_order", {});

    if (result && result.success) {
      say(
        "ordersMessage",
        "✅ కొత్త Order ఆటోమేటిక్‌గా Assign అయింది: " +
        (result.order_number || result.order_id || "")
      );

      await loadOrders();
    } else if (result && result.message) {
      say("ordersMessage", result.message);
    }

  } catch (e) {
    console.warn("Automatic order check:", e.message);
  } finally {
    autoAssignBusy = false;
  }
}

function startAutoAssignment() {
  if (autoAssignTimer || !isOnline) return;

  autoAssignOnce();
  autoAssignTimer = setInterval(autoAssignOnce, 12000);
}

function stopAutoAssignment() {
  if (autoAssignTimer) clearInterval(autoAssignTimer);
  autoAssignTimer = null;
}

function startOrderUpdates() {
  if (orderPollTimer) clearInterval(orderPollTimer);

  orderPollTimer = setInterval(loadOrders, 8000);

  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel);
  }

  if (!agent) return;

  realtimeChannel = supabase
    .channel("delivery-orders-" + agent.id)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "order_tracking",
        filter: "agent_id=eq." + agent.id
      },
      () => loadOrders()
    )
    .subscribe();
}

function stopOrderUpdates() {
  if (orderPollTimer) clearInterval(orderPollTimer);
  orderPollTimer = null;

  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel);
  }

  realtimeChannel = null;
}

async function assignNearest() {
  const btn = $("assignButton");

  setBusy(btn, true, "దగ్గరలోని Order వెతుకుతోంది...");

  try {
    if (!isOnline) {
      throw new Error("ముందుగా Go Online చేయండి.");
    }

    const fix = await getOneGpsFix();

    await callRpc("agent_update_live_location", {
      p_latitude: fix.coords.latitude,
      p_longitude: fix.coords.longitude,
      p_accuracy: fix.coords.accuracy
    });

    const result = await callRpc("agent_assign_nearest_order", {});

    say(
      "ordersMessage",
      result && result.success
        ? "✅ Order కేటాయించబడింది: " +
          (result.order_number || result.order_id)
        : (result && result.message) || "కొత్త Order అందుబాటులో లేదు."
    );

    await loadOrders();

  } catch (e) {
    say("ordersMessage", "Order Assign కాలేదు: " + e.message);
  } finally {
    setBusy(btn, false);
  }
}

async function loadOrders() {
  if (!agent || pageBusy) return;

  pageBusy = true;

  try {
    const { data: tracking, error } = await supabase
      .from("order_tracking")
      .select("id,order_id,status,assigned_at,updated_at,failure_reason")
      .eq("agent_id", agent.id)
      .order("assigned_at", { ascending: false });

    if (error) throw error;

    if (!tracking || !tracking.length) {
      currentOrders = [];
      renderActiveOrders();
      renderOldOrders();
      return;
    }

    const ids = tracking.map(x => x.order_id);

    const { data: orders, error: orderError } = await supabase
      .from("customer_orders")
      .select(`
        id,
        order_number,
        customer_name,
        customer_phone,
        quantity,
        total_amount,
        fulfilment,
        address,
        latitude,
        longitude,
        maps_url,
        payment_method,
        created_at,
        status
      `)
      .in("id", ids);

    if (orderError) throw orderError;

    const { data: payments, error: paymentError } = await supabase
      .from("delivery_payments")
      .select("order_id,payment_method,amount")
      .eq("delivery_agent_id", agent.id)
      .in("order_id", ids);

    if (paymentError) throw paymentError;

    const orderMap = new Map(
      (orders || []).map(x => [x.id, x])
    );

    const paymentMap = new Map(
      (payments || []).map(x => [x.order_id, x])
    );

    currentOrders = tracking
      .map(x => ({
        ...x,
        order: orderMap.get(x.order_id),
        payment: paymentMap.get(x.order_id) || null
      }))
      .filter(x => x.order);

    renderActiveOrders();
    renderOldOrders();

  } catch (e) {
    console.error("Load Orders Error:", e);
    $("orders").textContent = "Orders లోడ్ కాలేదు: " + e.message;
    say("oldOrdersMessage", "Old Orders లోడ్ కాలేదు: " + e.message);
  } finally {
    pageBusy = false;
  }
}

async function changeStatus(item, status, reason, btn) {
  setBusy(btn, true, "Update అవుతోంది...");

  try {
    await callRpc("agent_update_delivery_status", {
      p_order_id: item.order_id,
      p_new_status: status,
      p_failure_reason: reason
    });

    say("ordersMessage", "Order Status Updated: " + status);

    await loadOrders();

  } catch (e) {
    alert("Status Update కాలేదు: " + e.message);
  } finally {
    setBusy(btn, false);
  }
}

async function savePayment(
  item,
  method,
  amountInput,
  noteInput,
  payButton
) {
  const order = item.order;
  payButton.disabled = true;

  try {
    const entered = Number(amountInput.value);
    const total = Number(order.total_amount);

    if (!Number.isFinite(total) || total <= 0) {
      throw new Error(
        "ఈ ఆర్డర్ మొత్తం Databaseలో ₹0గా ఉంది. Owner ద్వారా ధర సరిచేయాలి."
      );
    }

    if (!Number.isFinite(entered) || entered <= 0) {
      throw new Error("సరైన మొత్తం నమోదు చేయండి.");
    }

    if (Math.abs(entered - total) > 0.001) {
      throw new Error(
        "పూర్తి Order Amount ₹" + total.toFixed(2) +
        " మాత్రమే నమోదు చేయాలి."
      );
    }

    await callRpc("agent_collect_delivery_payment", {
      p_order_id: order.id,
      p_payment_method: method.value,
      p_amount: entered,
      p_note: noteInput.value.trim() || null
    });

    alert("Payment విజయవంతంగా సేవ్ అయింది.");

    await loadOrders();

  } catch (e) {
    alert("Payment సేవ్ కాలేదు: " + e.message);
    payButton.disabled = false;
  }
}

function makeElement(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined && text !== null) {
    el.textContent = String(text);
  }
  if (className) el.className = className;
  return el;
}

function makeButton(text, color, onClick) {
  const btn = makeElement("button", text);
  btn.type = "button";
  btn.style.cssText
