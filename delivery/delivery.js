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
let lastActiveSignature = "";
let lastOldSignature = "";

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

  setBusy(btn, true, "Login అవుతోంది...");
  say("loginMessage", "Supabase Login తనిఖీ చేస్తున్నాం...");
  showDashboard(false);

  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (!data?.user?.id) throw new Error("User ID అందలేదు.");

    await loadAgent(data.user.id);
    showDashboard(true);
    say("loginMessage", "");

    lastActiveSignature = "";
    lastOldSignature = "";
    await loadOrders(true);
    startOrderUpdates();

    if (agent?.is_available) {
      startGps();
      startAutoAssignment();
    }

    say("availabilityMessage", "Login విజయవంతమైంది.");
  } catch (e) {
    console.error("Delivery login error:", e);
    supabase.auth.signOut().catch(() => {});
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
      e => reject(new Error("GPS సమస్య: " + e.message)),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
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
    say("locationMessage", "✅ Live GPS Updated · Accuracy " + Math.round(pos.coords.accuracy) + " m");
  } catch (e) {
    say("locationMessage", "GPS Update కాలేదు: " + e.message);
  } finally {
    gpsBusy = false;
  }
}

async function startGps() {
  if (!navigator.geolocation || !window.isSecureContext || gpsWatch !== null) return;
  gpsWatch = navigator.geolocation.watchPosition(
    pos => { if (isOnline) pushLocation(pos); },
    e => say("locationMessage", "GPS Error: " + e.message),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
  );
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
  setBusy(btn, true, value ? "Online అవుతోంది..." : "Offline అవుతోంది...");

  try {
    if (value) {
      await startGps();
      const fix = await getOneGpsFix();
      await callRpc("agent_set_availability", { p_is_available: true });
      setAvailabilityUI(true);
      await callRpc("agent_update_live_location", {
        p_latitude: fix.coords.latitude,
        p_longitude: fix.coords.longitude,
        p_accuracy: fix.coords.accuracy
      });
      say("availabilityMessage", "మీరు ఇప్పుడు Online.");
      await loadOrders(true);
      startAutoAssignment();
    } else {
      if (currentOrders.some(x => isActiveStatus(x.status))) {
        throw new Error("మీకు Active Orders ఉన్నాయి. వాటిని పూర్తి చేసిన తర్వాత Offline అవ్వండి.");
      }
      stopAutoAssignment();
      await callRpc("agent_set_availability", { p_is_available: false });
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
      say("ordersMessage", "✅ కొత్త Order Assign అయింది: " + (result.order_number || ""));
      await loadOrders(true);
    }
  } catch (e) {
    console.warn("Auto assign:", e.message);
  } finally {
    autoAssignBusy = false;
  }
}

function startAutoAssignment() {
  if (autoAssignTimer || !isOnline) return;
  autoAssignOnce();
  autoAssignTimer = setInterval(autoAssignOnce, 15000);
}

function stopAutoAssignment() {
  if (autoAssignTimer) clearInterval(autoAssignTimer);
  autoAssignTimer = null;
}

function startOrderUpdates() {
  if (orderPollTimer) clearInterval(orderPollTimer);
  orderPollTimer = setInterval(() => loadOrders(false), 12000);

  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  if (!agent) return;

  realtimeChannel = supabase
    .channel("delivery-orders-" + agent.id)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "order_tracking", filter: "agent_id=eq." + agent.id },
      () => loadOrders(false)
    )
    .subscribe();
}

function stopOrderUpdates() {
  if (orderPollTimer) clearInterval(orderPollTimer);
  orderPollTimer = null;
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = null;
}

async function assignNearest() {
  const btn = $("assignButton");
  setBusy(btn, true, "వెతుకుతోంది...");
  try {
    if (!isOnline) throw new Error("ముందుగా Go Online చేయండి.");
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
        ? "✅ Order కేటాయించబడింది: " + (result.order_number || result.order_id)
        : (result && result.message) || "కొత్త Order అందుబాటులో లేదు."
    );
    await loadOrders(true);
  } catch (e) {
    say("ordersMessage", "Order Assign కాలేదు: " + e.message);
  } finally {
    setBusy(btn, false);
  }
}

async function loadOrders(forceRender = false) {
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
      renderActiveOrders(forceRender);
      renderOldOrders(forceRender);
      return;
    }

    const ids = tracking.map(x => x.order_id);

    const { data: orders, error: orderError } = await supabase
      .from("customer_orders")
      .select("id,order_number,customer_name,customer_phone,quantity,unit_price,total_amount,fulfilment,address,latitude,longitude,maps_url,payment_method,created_at,status")
      .in("id", ids);

    if (orderError) throw orderError;

    const { data: payments, error: paymentError } = await supabase
      .from("delivery_payments")
      .select("order_id,payment_method,amount")
      .eq("delivery_agent_id", agent.id)
      .in("order_id", ids);

    if (paymentError) throw paymentError;

    const orderMap = new Map((orders || []).map(x => [x.id, x]));
    const paymentMap = new Map((payments || []).map(x => [x.order_id, x]));

    currentOrders = tracking
      .map(x => ({
        ...x,
        order: orderMap.get(x.order_id),
        payment: paymentMap.get(x.order_id) || null
      }))
      .filter(x => x.order);

    renderActiveOrders(forceRender);
    renderOldOrders(forceRender);

  } catch (e) {
    console.error("Load Orders Error:", e);
  } finally {
    pageBusy = false;
  }
}

async function changeStatus(item, status, reason, btn) {
  if (btn) setBusy(btn, true, "Update అవుతోంది...");
  try {
    await callRpc("agent_update_delivery_status", {
      p_order_id: item.order_id,
      p_new_status: status,
      p_failure_reason: reason
    });
    say("ordersMessage", "✅ Order పూర్తయింది (" + status + ")");
    await loadOrders(true);
  } catch (e) {
    alert("Status Update కాలేదు: " + e.message);
  } finally {
    if (btn) setBusy(btn, false);
  }
}

// అమౌంట్ వేసి Save & Complete నొక్కగానే పేమెంట్ సేవ్ అయి ఆర్డర్ వెంటనే End (Delivered) అవుతుంది
async function savePaymentAndComplete(item, method, amountInput, noteInput, payButton) {
  const order = item.order;
  setBusy(payButton, true, "సేవ్ & పూర్తి అవుతోంది...");

  try {
    const entered = Number(amountInput.value);
    const dbTotal = Number(order.total_amount || 0);

    if (!Number.isFinite(entered) || entered <= 0) {
      throw new Error("దయచేసి కస్టమర్ ఇచ్చిన అమౌంట్ (₹) ఎంటర్ చేయండి.");
    }

    if (dbTotal > 0 && Math.abs(entered - dbTotal) > 0.5) {
      const ok = confirm(
        "Order Amount ₹" + dbTotal.toFixed(2) + " కానీ మీరు ₹" + entered.toFixed(2) + " వేశారు. ఇదే అమౌంట్‌తో ఆర్డర్ పూర్తి చేయాలా?"
      );
      if (!ok) {
        setBusy(payButton, false);
        return;
      }
    }

    // 1. Save Payment
    await callRpc("agent_collect_delivery_payment", {
      p_order_id: order.id,
      p_payment_method: method.value,
      p_amount: entered,
      p_note: noteInput.value.trim() || null
    });

    // 2. Immediately mark order as Delivered (End Order)
    await callRpc("agent_update_delivery_status", {
      p_order_id: item.order_id,
      p_new_status: "delivered",
      p_failure_reason: null
    });

    say("ordersMessage", "✅ ₹" + entered.toFixed(2) + " పేమెంట్ సేవ్ అయింది & ఆర్డర్ పూర్తయింది!");
    await loadOrders(true);

  } catch (e) {
    alert("సమస్య: " + e.message);
    setBusy(payButton, false);
  }
}

function makeElement(tag, text, className) {
  const el = document.createElement(tag);
  if (text !== undefined && text !== null) el.textContent = String(text);
  if (className) el.className = className;
  return el;
}

function makeButton(text, color, onClick) {
  const btn = makeElement("button", text);
  btn.type = "button";
  btn.style.cssText =
    "padding:12px 14px;border:0;border-radius:8px;" +
    "background:" + color + ";color:white;font-weight:700;" +
    "cursor:pointer;margin-top:8px;";
  btn.addEventListener("click", () => onClick(btn));
  return btn;
}

function addOrderInfo(parent, label, value) {
  const p = document.createElement("p");
  p.style.margin = "6px 0";
  const strong = makeElement("strong", label + ": ");
  p.appendChild(strong);
  p.appendChild(document.createTextNode(value || "వివరాలు లేవు"));
  parent.appendChild(p);
}

function createOrderCard(item, old = false) {
  const order = item.order;
  const card = document.createElement("div");

  card.style.cssText =
    "background:white;border:2px solid " + (old ? "#e2e8f0" : "#059669") + ";" +
    "border-radius:12px;padding:15px;margin:12px 0;" +
    "box-shadow:0 2px 7px rgba(0,0,0,.05);";

  card.appendChild(makeElement("h3", "Order #" + (order.order_number || order.id)));

  const status = makeElement("span", String(item.status || "Unknown").toUpperCase());
  status.style.cssText =
    "display:inline-block;padding:6px 10px;border-radius:20px;" +
    "background:#e0f2fe;color:#075985;font-size:12px;" +
    "font-weight:bold;margin-bottom:10px;";
  card.appendChild(status);

  const calcTotal = Number(order.total_amount) > 0
    ? Number(order.total_amount)
    : Number(order.quantity || 0) * Number(order.unit_price || 0);

  addOrderInfo(card, "Customer", order.customer_name);
  addOrderInfo(card, "Phone", order.customer_phone);
  addOrderInfo(card, "Quantity", order.quantity + " KG");
  addOrderInfo(card, "Order Amount", "₹" + calcTotal.toFixed(2));
  addOrderInfo(card, "Delivery Type", order.fulfilment);
  addOrderInfo(card, "Address", order.address);
  addOrderInfo(card, "Payment Method", order.payment_method);
  addOrderInfo(card, "Order Date", formatOrderDate(order.created_at));
  addOrderInfo(card, "Order Time", formatOrderTime(order.created_at));

  const age = makeElement("p");
  age.dataset.orderAge = order.created_at || "";
  age.textContent = "⏱️ " + timeAgo(order.created_at);
  card.appendChild(age);

  if (order.customer_phone) {
    const phone = String(order.customer_phone).replace(/[^\d+]/g, "");
    if (/^\+?\d{10,15}$/.test(phone)) {
      const link = makeElement("a", "📞 Call Customer");
      link.href = "tel:" + phone;
      link.style.cssText =
        "display:block;text-align:center;padding:11px 12px;" +
        "background:#16a34a;color:white;border-radius:8px;" +
        "text-decoration:none;margin-top:8px;font-weight:bold;";
      card.appendChild(link);
    }
  }

  const mapUrl = safeMapUrl(order);
  if (mapUrl) {
    const link = makeElement("a", "📍 Open Google Maps");
    link.href = mapUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.style.cssText =
      "display:block;text-align:center;padding:11px 12px;" +
      "background:#2563eb;color:white;border-radius:8px;" +
      "text-decoration:none;margin-top:8px;font-weight:bold;";
    card.appendChild(link);
  }

  if (item.failure_reason) addOrderInfo(card, "Failure Reason", item.failure_reason);

  if (item.payment) {
    addOrderInfo(card, "Collected Payment", "₹" + Number(item.payment.amount).toFixed(2));
    addOrderInfo(card, "Collected Through", item.payment.payment_method);
  }

  if (!old) renderOrderActions(card, item, calcTotal);

  return card;
}

function renderOrderActions(card, item, calcTotal) {
  const status = normalizedStatus(item.status);

  if (status === "ready") {
    card.appendChild(makeButton(
      "🚴 Start Delivery",
      "#2563eb",
      btn => changeStatus(item, "out_for_delivery", null, btn)
    ));
  }

  if (status === "out for delivery") {
    if (!item.payment) {
      renderPaymentForm(card, item, calcTotal);
    } else {
      card.appendChild(makeButton(
        "✅ End Order (Delivered)",
        "#16a34a",
        btn => changeStatus(item, "delivered", null, btn)
      ));
    }

    card.appendChild(makeButton(
      "❌ Failed Delivery",
      "#dc2626",
      btn => {
        const reason = prompt("Delivery ఎందుకు కాలేదు?");
        if (!reason || !reason.trim()) {
          alert("Failure Reason నమోదు చేయండి.");
          return;
        }
        changeStatus(item, "failed_delivery", reason.trim(), btn);
      }
    ));
  }
}

function renderPaymentForm(card, item, calcTotal) {
  const section = document.createElement("div");
  section.style.cssText =
    "margin-top:15px;padding:12px;background:#f0fdf4;" +
    "border:1px solid #86efac;border-radius:10px;";

  section.appendChild(makeElement("h4", "💰 అమౌంట్ వేసి ఆర్డర్ పూర్తి చేయండి"));

  const amount = document.createElement("input");
  amount.type = "number";
  amount.step = "0.01";
  amount.min = "1";
  amount.value = calcTotal > 0 ? calcTotal.toFixed(2) : "";
  amount.placeholder = "అమౌంట్ (₹) నమోదు చేయండి";

  const method = document.createElement("select");
  [
    ["cash", "Cash"],
    ["upi", "UPI"]
  ].forEach(([value, label]) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    method.appendChild(option);
  });

  const note = document.createElement("input");
  note.type = "text";
  note.placeholder = "Payment Note (Optional)";

  [amount, method, note].forEach(el => {
    el.style.cssText
