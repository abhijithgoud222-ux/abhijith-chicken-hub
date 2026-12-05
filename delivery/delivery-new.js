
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

function addText(parent, text, cls) {
  const p = document.createElement("p");
  p.textContent = text;
  if (cls) p.className = cls;
  parent.appendChild(p);
  return p;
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
}

async function login() {
  const btn = $("loginButton");
  const email = $("email").value.trim();
  const password = $("password").value;

  if (!email || !password) {
    say("loginMessage", "Email, Password నమోదు చేయండి.");
    return;
  }

  setBusy(btn, true, "Login అవుతోంది...");
  say("loginMessage", "");

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) throw error;

    await loadAgent(data.user.id);
    showDashboard(true);
    await loadOrders();
    startOrderUpdates();

    if (agent.is_available) {
      await startGps();
      startAutoAssignment();
    }

    say("availabilityMessage", "Login విజయవంతమైంది.");
  } catch (e) {
    await supabase.auth.signOut();
    agent = null;
    showDashboard(false);
    say("loginMessage", "Login విఫలమైంది: " + e.message);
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

  const btn = value
    ? $("onlineButton")
    : $("offlineButton");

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
      if (currentOrders.some(x => isActiveStatus(x.status))) {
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

  orderPollTimer = setInterval(loadOrders, 10000);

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
  $("orders").textContent = "ఆర్డర్లు లోడ్ అవుతున్నాయి...";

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

function createButton(label, className, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = label;
  if (className) btn.className = className;
  btn.addEventListener("click", onClick);
  return btn;
}

function renderOrderCard(item, isOld = false) {
  const order = item.order;
  const card = document.createElement("div");
  card.className = "order-card";

  const status = normalizedStatus(item.status || order.status);
  const title = document.createElement("h3");
  title.textContent = "Order #" + (order.order_number || order.id);
  card.appendChild(title);

  addText(card, "Customer: " + (order.customer_name || "—"));
  addText(card, "Mobile: " + (order.customer_phone || "—"));
  addText(card, "Quantity: " + (order.quantity ?? "—"));
  addText(card, "Amount: ₹" + Number(order.total_amount || 0).toFixed(2));
  addText(card, "Delivery: " + (order.fulfilment || "—"));
  addText(card, "Status: " + status);
  addText(card, "Order Date: " + formatOrderDate(order.created_at));
  addText(card, "Assigned: " + formatOrderTime(item.assigned_at));

  if (item.failure_reason) {
    addText(card, "Reason: " + item.failure_reason);
  }

  if (order.address) {
    addText(card, "Address: " + order.address);
  }

  const mapUrl = safeMapUrl(order);

  if (mapUrl) {
    const mapLink = document.createElement("a");
    mapLink.href = mapUrl;
    mapLink.target = "_blank";
    mapLink.rel = "noopener";
    mapLink.textContent = "📍 Open Map";
    card.appendChild(mapLink);
  }

  if (item.payment) {
    addText(
      card,
      "Payment: " + item.payment.payment_method +
      " — ₹" + Number(item.payment.amount || 0).toFixed(2)
    );
  }

  if (!isOld) {
    const actions = document.createElement("div");
    actions.className = "order-actions";

    if (status === "Ready") {
      actions.appendChild(
        createButton("Start Delivery", "primary", () =>
          changeStatus(item, "Out for Delivery", null, null)
        )
      );
    }

    if (status === "Out for Delivery") {
      if (!item.payment) {
        const paymentTitle = document.createElement("strong");
        paymentTitle.textContent = "Collect Payment";
        actions.appendChild(paymentTitle);

        const method = document.createElement("select");
        method.innerHTML = `
          <option value="Cash">Cash</option>
          <option value="UPI">UPI</option>
        `;

        const amount = document.createElement("input");
        amount.type = "number";
        amount.placeholder = "Collected Amount";
        amount.value = Number(order.total_amount || 0);
        amount.step = "0.01";

        const note = document.createElement("input");
        note.type = "text";
        note.placeholder = "Payment Note (Optional)";

        const payButton = createButton("Save Payment", "primary", () =>
          savePayment(item, method, amount, note, payButton)
        );

        actions.append(method, amount, note, payButton);
      } else {
        actions.appendChild(
          createButton("Mark Delivered", "primary", () =>
            changeStatus(item, "Delivered", null, null)
          )
        );
      }

      actions.appendChild(
        createButton("Failed Delivery", "danger", () => {
          const reason = prompt("Delivery Fail అవడానికి కారణం నమోదు చేయండి:");
          if (reason && reason.trim()) {
            changeStatus(item, "Failed Delivery", reason.trim(), null);
          }
        })
      );
    }

    card.appendChild(actions);
  }

  return card;
}

function renderActiveOrders() {
  const container = $("orders");
  container.replaceChildren();

  const active = currentOrders
    .filter(x => isActiveStatus(x.status))
    .sort((a, b) =>
      new Date(b.assigned_at || 0) - new Date(a.assigned_at || 0)
    );

  if (!active.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ప్రస్తుతం మీకు Active Orders లేవు.";
    container.appendChild(empty);
    return;
  }

  active.forEach(item => {
    container.appendChild(renderOrderCard(item, false));
  });
}

function getOldOrderDate(item) {
  return item.updated_at || item.assigned_at || item.order.created_at;
}

function renderOldOrders() {
  const container = $("oldOrders");
  if (!container) return;

  container.replaceChildren();

  const search = ($("oldOrderSearch")?.value || "")
    .trim()
    .toLowerCase();

  const selectedDate = $("oldOrderDate")?.value || "";

  const selectedTab = oldOrdersDateMode || "all";

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  let old = currentOrders.filter(x =>
    isOldStatus(x.status || x.order.status)
  );

  if (selectedTab === "today") {
    old = old.filter(x => {
      const d = new Date(getOldOrderDate(x));
      return !isNaN(d) && d >= today && d < new Date(today.getTime() + 86400000);
    });
  } else if (selectedTab === "yesterday") {
    old = old.filter(x => {
      const d = new Date(getOldOrderDate(x));
      return !isNaN(d) && d >= yesterday && d < today;
    });
  } else if (selectedDate) {
    old = old.filter(x => {
      const d = new Date(getOldOrderDate(x));
      if (isNaN(d)) return false;

      const localDate =
        d.getFullYear() + "-" +
        String(d.getMonth() + 1).padStart(2, "0") + "-" +
        String(d.getDate()).padStart(2, "0");

      return localDate === selectedDate;
    });
  }

  if (search) {
    old = old.filter(x => {
      const order = x.order;

      return String(order.order_number || "").toLowerCase().includes(search) ||
        String(order.customer_name || "").toLowerCase().includes(search) ||
        String(order.customer_phone || "").toLowerCase().includes(search);
    });
  }

  old.sort((a, b) =>
    new Date(getOldOrderDate(b)) - new Date(getOldOrderDate(a))
  );

  say("oldOrdersMessage", old.length + " పాత Orders కనిపిస్తున్నాయి.");

  if (!old.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ఈ తేదీ / Search కు Orders లేవు.";
    container.appendChild(empty);
    return;
  }

  old.forEach(item => {
    container.appendChild(renderOrderCard(item, true));
  });
}

function setupOldOrders() {
  $("oldOrdersToggle")?.addEventListener("click", () => {
    const panel = $("oldOrdersPanel");
    const opening = panel.style.display !== "block";

    panel.style.display = opening ? "block" : "none";
    $("oldOrdersToggle").textContent =
      opening ? "Hide Old Orders" : "Old Orders";

    if (opening) renderOldOrders();
  });

  $("todayButton")?.addEventListener("click", () => {
    oldOrdersDateMode = "today";
    $("oldOrderDate").value = "";
    renderOldOrders();
  });

  $("yesterdayButton")?.addEventListener("click", () => {
    oldOrdersDateMode = "yesterday";
    $("oldOrderDate").value = "";
    renderOldOrders();
  });

  $("oldOrderDate")?.addEventListener("change", () => {
    oldOrdersDateMode = "all";
    renderOldOrders();
  });

  $("searchOldOrdersButton")?.addEventListener("click", renderOldOrders);

  $("oldOrderSearch")?.addEventListener("input", renderOldOrders);
}

async function logout() {
  stopGps();
  stopAutoAssignment();
  stopOrderUpdates();

  await supabase.auth.signOut();

  agent = null;
  currentOrders = [];
  isOnline = false;

  $("dashboard").classList.add("hidden");
  $("loginSection").classList.remove("hidden");
}

function setupDeliveryPage() {
  $("loginButton")?.addEventListener("click", login);
  $("onlineButton")?.addEventListener("click", () => setOnline(true));
  $("offlineButton")?.addEventListener("click", () => setOnline(false));
  $("assignButton")?.addEventListener("click", assignNearest);
  $("refreshButton")?.addEventListener("click", loadOrders);
  $("logoutButton")?.addEventListener("click", logout);

  setupOldOrders();
}

async function restoreSession() {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;

    if (!data.session) return;

    const loaded = await loadAgent(data.session.user);

    if (!loaded) return;

    showDashboard();
    await loadOrders();

    if (isOnline) {
      startGps();
      startAutoAssignment();
    }

    startOrderUpdates();

  } catch (e) {
    console.error("Session restore:", e);
  }
}

supabase.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") {
    stopGps();
    stopAutoAssignment();
    stopOrderUpdates();
  }
});

setupDeliveryPage();
restoreSession();
