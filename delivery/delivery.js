import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const SUPABASE_URL = "https://qgrsxemkkqjrtewxobqt.supabase.co";
const SUPABASE_KEY = "sb_publishable_O3bV2fyqcnZMW9m5xcwtLQ_EhNkluJy";

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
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

function say(id, msg) { $(id).textContent = msg || ""; }

function setBusy(btn, busy, label) {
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
  const lat = Number(o.latitude), lon = Number(o.longitude);
  if (o.latitude !== null && o.longitude !== null &&
      Number.isFinite(lat) && Number.isFinite(lon) &&
      lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
    return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(lat + "," + lon);
  }
  if (o.maps_url) {
    try {
      const u = new URL(o.maps_url);
      if (u.protocol === "https:" && ["google.com", "www.google.com", "maps.google.com"].includes(u.hostname)) return u.href;
    } catch {}
  }
  if (o.address) return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(o.address);
  return null;
}

function addText(parent, text, cls) {
  const p = document.createElement("p");
  p.textContent = text;
  if (cls) p.className = cls;
  parent.appendChild(p);
  return p;
}

function activeStatus(status) {
  return ["Ready", "Out for Delivery"].includes(status);
}

function formatOrderDate(value) {
  if (!value) return "తేదీ అందుబాటులో లేదు";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "తేదీ అందుబాటులో లేదు";
  return d.toLocaleDateString("en-IN", { timeZone:"Asia/Kolkata", day:"2-digit", month:"2-digit", year:"numeric" });
}

function formatOrderTime(value) {
  if (!value) return "సమయం అందుబాటులో లేదు";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "సమయం అందుబాటులో లేదు";
  return d.toLocaleTimeString("en-IN", { timeZone:"Asia/Kolkata", hour:"2-digit", minute:"2-digit", hour12:true });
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
    return remaining ? hours + " గంటలు " + remaining + " నిమిషాల క్రితం" : hours + " గంటల క్రితం";
  }
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours ? days + " రోజుల " + remainingHours + " గంటల క్రితం" : days + " రోజుల క్రితం";
}

function updateOrderAges() {
  document.querySelectorAll("[data-order-age]").forEach(el => {
    el.textContent = "⏱️ " + timeAgo(el.dataset.orderAge);
  });
}

async function callRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  if (data && data.success === false) throw new Error(data.message || "Request failed");
  return data;
}

async function loadAgent(uid) {
  const { data, error } = await supabase.from("delivery_agents")
    .select("id,name,phone,is_active,is_available")
    .eq("user_id", uid).maybeSingle();
  if (error) throw error;
  if (!data || !data.is_active) throw new Error("ఈ Login‌కు Active Delivery Agent అనుమతి లేదు.");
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
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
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
    if (!navigator.geolocation) return reject(new Error("ఈ బ్రౌజర్ GPS‌కు మద్దతు ఇవ్వదు."));
    navigator.geolocation.getCurrentPosition(
      resolve,
      e => reject(new Error("GPS అనుమతి/సిగ్నల్ సమస్య: " + e.message)),
      { enableHighAccuracy:true, maximumAge:0, timeout:20000 }
    );
  });
}

async function pushLocation(pos) {
  if (!agent || !isOnline || gpsBusy) return;
  gpsBusy = true;
  try {
    await callRpc("agent_update_live_location", {
      p_latitude:pos.coords.latitude,
      p_longitude:pos.coords.longitude,
      p_accuracy:pos.coords.accuracy
    });
    say("locationMessage", "✅ Live GPS Updated · Accuracy " + Math.round(pos.coords.accuracy) + " m");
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
    pos => { if (isOnline) pushLocation(pos); else say("locationMessage", "GPS Fix అందింది."); },
    e => say("locationMessage", "GPS Error: " + e.message),
    { enableHighAccuracy:true, maximumAge:5000, timeout:20000 }
  );
  say("locationMessage", "GPS Permission తనిఖీ చేస్తున్నాం...");
}

function stopGps() {
  if (gpsWatch !== null && navigator.geolocation) navigator.geolocation.clearWatch(gpsWatch);
  gpsWatch = null;
  say("locationMessage", "GPS Tracking ఆపబడింది.");
}

async function setOnline(value) {
  if (!agent) return;
  const btn = value ? $("onlineButton") : $("offlineButton");
  setBusy(btn, true, value ? "Online అవుతోంది..." : "Offline అవుతోంది...");
  try {
    if (value) {
      if (!window.isSecureContext) throw new Error("GPS కోసం HTTPS Website అవసరం.");
      await startGps();
      const fix = await getOneGpsFix();
      await callRpc("agent_set_availability", { p_is_available:true });
      setAvailabilityUI(true);
      await callRpc("agent_update_live_location", {
        p_latitude:fix.coords.latitude,
        p_longitude:fix.coords.longitude,
        p_accuracy:fix.coords.accuracy
      });
      say("availabilityMessage", "మీరు ఇప్పుడు Online. కొత్త Orders ఆటోమేటిక్‌గా వెతుకుతాం.");
      await loadOrders();
      startAutoAssignment();
    } else {
      if (currentOrders.some(x => activeStatus(x.status))) {
        throw new Error("మీకు Active Orders ఉన్నాయి. వాటిని పూర్తి చేసిన తర్వాత Offline అవ్వండి.");
      }
      stopAutoAssignment();
      await callRpc("agent_set_availability", { p_is_available:false });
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

/*
  Existing RPC agent_assign_nearest_order() is called periodically while
  the agent is online. This removes the need to press the manual button
  for every new Ready order. Server-side RPC remains responsible for
  choosing and assigning the nearest eligible order.
*/
async function autoAssignOnce() {
  if (!agent || !isOnline || autoAssignBusy) return;
  autoAssignBusy = true;
  try {
    const fix = await getOneGpsFix();
    await callRpc("agent_update_live_location", {
      p_latitude:fix.coords.latitude,
      p_longitude:fix.coords.longitude,
      p_accuracy:fix.coords.accuracy
    });
    const result = await callRpc("agent_assign_nearest_order", {});
    if (result && result.success) {
      say("ordersMessage", "✅ కొత్త Order ఆటోమేటిక్‌గా Assign అయింది: " + (result.order_number || result.order_id || ""));
      await loadOrders();
    } else if (result && result.message) {
      say("ordersMessage", result.message);
    }
  } catch (e) {
    // Do not show repeated GPS/empty-queue errors as disruptive alerts.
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
  orderPollTimer = setInterval(() => loadOrders(), 10000);

  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  if (!agent) return;
  realtimeChannel = supabase.channel("delivery-orders-" + agent.id)
    .on("postgres_changes", {
      event:"*", schema:"public", table:"order_tracking",
      filter:"agent_id=eq." + agent.id
    }, () => loadOrders())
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
  setBusy(btn, true, "దగ్గరలోని Order వెతుకుతోంది...");
  try {
    if (!isOnline) throw new Error("ముందుగా Go Online చేయండి.");
    const fix = await getOneGpsFix();
    await callRpc("agent_update_live_location", {
      p_latitude:fix.coords.latitude,
      p_longitude:fix.coords.longitude,
      p_accuracy:fix.coords.accuracy
    });
    const result = await callRpc("agent_assign_nearest_order", {});
    say("ordersMessage",
      result && result.success ? "✅ Order కేటాయించబడింది: " + (result.order_number || result.order_id) :
      (result && result.message) || "కొత్త Order అందుబాటులో లేదు."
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
  const box = $("orders");
  box.textContent = "ఆర్డర్లు లోడ్ అవుతున్నాయి...";
  try {
    const { data:tracking, error } = await supabase.from("order_tracking")
      .select("id,order_id,status,assigned_at,updated_at,failure_reason")
      .eq("agent_id", agent.id)
      .order("assigned_at", { ascending:false });
    if (error) throw error;

    if (!tracking || !tracking.length) {
      currentOrders = [];
      box.textContent = "మీకు ఇంకా ఆర్డర్లు కేటాయించలేదు. Onlineలో ఉండండి; కొత్త Ready Order కోసం ఆటోమేటిక్‌గా తనిఖీ జరుగుతుంది.";
      return;
    }

    const ids = tracking.map(x => x.order_id);
    const { data:orders, error:orderError } = await supabase.from("customer_orders")
      .select("id,order_number,customer_name,customer_phone,quantity,total_amount,fulfilment,address,status,latitude,longitude,maps_url,payment_method,created_at")
      .in("id", ids);
    if (orderError) throw orderError;

    const { data:payments, error:paymentError } = await supabase.from("delivery_payments")
      .select("order_id,payment_method,amount")
      .eq("delivery_agent_id", agent.id)
      .in("order_id", ids);
    if (paymentError) throw paymentError;

    const orderMap = new Map((orders || []).map(x => [x.id, x]));
    const paymentMap = new Map((payments || []).map(x => [x.order_id, x]));
    currentOrders = tracking.map(x => ({
      ...x, order:orderMap.get(x.order_id), payment:paymentMap.get(x.order_id) || null
    })).filter(x => x.order);

    renderOrders();
  } catch (e) {
    box.textContent = "Orders లోడ్ కాలేదు: " + e.message;
  } finally {
    pageBusy = false;
  }
}

async function changeStatus(item, status, reason, btn) {
  setBusy(btn, true, "Update అవుతోంది...");
  try {
    await callRpc("agent_update_delivery_status", {
      p_order_id:item.order_id,
      p_new_status:status,
      p_failure_reason:reason
    });
    say("ordersMessage", "Order Status Updated: " + status);
    await loadOrders();
  } catch (e) {
    alert("Status Update కాలేదు: " + e.message);
  } finally {
    setBusy(btn, false);
  }
}

async function savePayment(item, method, amountInput, noteInput, payButton, card) {
  const order = item.order;
  payButton.disabled = true;
  try {
    const entered = Number(amountInput.value);
    const total = Number(order.total_amount);
    if (!Number.isFinite(total) || total <= 0) {
      throw new Error("ఈ ఆర్డర్ మొత్తం Databaseలో ₹0గా ఉంది. Payment తీసుకునే ముందు Owner ద్వారా ఆర్డర్ ధర సరిచేయాలి. ఈ పాత ఆర్డర్‌కు ఊహించి మొత్తం నమోదు చేయవద్దు.");
    }
    if (!Number.isFinite(entered) || entered <= 0) throw new Error("సరైన మొత్తం నమోదు చేయండి.");
    if (Math.abs(entered - total) > 0.001) throw new Error("పూర్తి Order Amount ₹" + total.toFixed(2) + " మాత్రమే నమోదు చేయాలి.");

    await callRpc("agent_collect_delivery_payment", {
      p_order_id:order.id,
      p_payment_method:method.value,
      p_amount:entered,
      p_note:noteInput.value.trim() || null
    });

    alert("Payment విజయవంతంగా సేవ్ అయింది.");
    await loadOrders();
  } catch (e) {
    alert("Payment సేవ్ కాలేదు: " + e.message);
    payButton.disabled = false;
  }
}

function renderOrders() {
  const box = $("orders");
  box.replaceChildren();
  if (!currentOrders.length) {
    box.textContent = "ఆర్డర్లు లేవు.";
    return;
  }

  currentOrders.forEach(item => {
    const order = item.order;
    const card = document.createElement("article");
    card.className = "order";

    const head = document.createElement("div");
    head.className = "topline";
    const title = document.createElement("strong");
    title.textContent = "Order: " + (order.order_number || order.id);
    const badge = document.createElement("span");
    badge.className = "status";
    badge.textContent = item.status;
    head.append(title, badge);
    card.appendChild(head);

    const timeBox = document.createElement("div");
    timeBox.className = "order-time";
    addText(timeBox, "📅 ఆర్డర్ తేదీ: " + formatOrderDate(order.created_at));
    addText(timeBox, "🕒 ఆర్డర్ సమయం: " + formatOrderTime(order.created_at));
    const age = document.createElement("p");
    age.className = "order-age";
    age.dataset.orderAge = order.created_at || "";
    age.textContent = "⏱️ " + timeAgo(order.created_at);
    timeBox.appendChild(age);
    card.appendChild(timeBox);

    addText(card, "Customer: " + (order.customer_name || "—"));
    addText(card, "Mobile: " + (order.customer_phone || "—"));
    addText(card, "Quantity: " + (order.quantity ?? "—") + " KG");

    const total = Number(order.total_amount);
    addText(card, "Amount: ₹" + (Number.isFinite(total) ? total.toFixed(2) : "0.00"),
      (!Number.isFinite(total) || total <= 0) ? "amount-warning" : "");

    if (!Number.isFinite(total) || total <= 0) {
      addText(card, "⚠️ ఈ Orderలో మొత్తం ₹0గా ఉంది. Payment తీసుకోకండి. కొత్త ఆర్డర్ ధర సరిగా సేవ్ అయ్యేలా Owner/Admin సరిచేయాలి.", "small amount-warning");
    }

    addText(card, "Delivery: " + (order.fulfilment || "—"));
    addText(card, "Address: " + (order.address || "Shop Pickup"));
    if (item.failure_reason) addText(card, "Last failure reason: " + item.failure_reason, "small");

    if (order.fulfilment === "Home Delivery") {
      const url = safeMapUrl(order);
      if (url) {
        const link = document.createElement("a");
        link.className = "map";
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "📍 Navigate to Customer";
        card.appendChild(link);
      } else {
        addText(card, "Customer GPS/Address అందుబాటులో లేదు.", "small");
      }
    }

    if (item.status === "Ready") {
      const start = document.createElement("button");
      start.textContent = "Start Delivery · Out for Delivery";
      start.addEventListener("click", () => changeStatus(item, "Out for Delivery", null, start));
      card.appendChild(start);
    }

    if (item.status === "Out for Delivery" && item.payment) {
      addText(card, "✅ Payment Received: " + item.payment.payment_method + " · ₹" + Number(item.payment.amount).toFixed(2));
      const delivered = document.createElement("button");
      delivered.textContent = "Confirm Delivered";
      delivered.addEventListener("click", () => changeStatus(item, "Delivered", null, delivered));
      card.appendChild(delivered);
    }

    if (item.status === "Out for Delivery" && !item.payment) {
      const heading = document.createElement("h4");
      heading.textContent = "Collect Full Payment";
      card.appendChild(heading);

      const method = document.createElement("select");
      [["Cash","Cash"],["UPI","UPI"]].forEach(([value,label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        method.appendChild(option);
      });

      const amount = document.createElement("input");
      amount.type = "number";
      amount.inputMode = "decimal";
      amount.step = "0.01";
      amount.min = "0.01";
      amount.value = Number.isFinite(total) && total > 0 ? total.toFixed(2) : "";
      amount.placeholder = "Full amount";
      amount.disabled = !Number.isFinite(total) || total <= 0;

      const note = document.createElement("input");
      note.placeholder = "Payment note (optional)";

      const pay = document.createElement("button");
      pay.className = "blue";
      pay.textContent = "Save Payment";
      pay.disabled = amount.disabled;
      pay.addEventListener("click", () => savePayment(item, method, amount, note, pay, card));
      card.append(method, amount, note, pay);

      const reason = document.createElement("textarea");
      reason.rows = 2;
      reason.placeholder = "Failed Delivery కారణం తప్పనిసరిగా నమోదు చేయండి";
      const fail = document.createElement("button");
      fail.className = "danger";
      fail.textContent = "Failed Delivery";
      fail.addEventListener("click", () => {
        if (!reason.value.trim()) {
          alert("Failed Delivery కారణం నమోదు చేయండి.");
          return;
        }
        changeStatus(item, "Failed Delivery", reason.value.trim(), fail);
      });
      card.append(reason, fail);
      addText(card, "Delivered చేయడానికి ముందుగా పూర్తి Payment సేవ్ చేయాలి. ఒక Order‌కు ఒక్క Payment మాత్రమే.", "small");
    }

    box.appendChild(card);
  });
  updateOrderAges();
  
}

// Login button
$("loginButton").addEventListener("click", login);

// Online button
$("onlineButton").addEventListener("click", () => {
  setOnline(true);
});

// Offline button
$("offlineButton").addEventListener("click", () => {
  setOnline(false);
});

// Find nearest order
$("assignButton").addEventListener("click", assignNearest);

// Refresh orders
$("refreshButton").addEventListener("click", loadOrders);

// Logout button
$("logoutButton").addEventListener("click", async () => {
  try {
    stopAutoAssignment();
    stopOrderUpdates();
    stopGps();

    await supabase.auth.signOut();

    agent = null;
    currentOrders = [];
    isOnline = false;

    showDashboard(false);
    say("loginMessage", "మీరు Logout అయ్యారు.");
    say("availabilityMessage", "");
    say("ordersMessage", "");

  } catch (e) {
    alert("Logout సమస్య: " + e.message);
  }
});

// Restore existing login session
async function restoreSession() {
  try {
    const { data, error } = await supabase.auth.getSession();

    if (error) throw error;

    if (data.session && data.session.user) {
      await loadAgent(data.session.user.id);
      showDashboard(true);
      await loadOrders();
      startOrderUpdates();

      if (agent.is_available) {
        await startGps();
        startAutoAssignment();
      }
    }
  } catch (e) {
    console.error("Session Restore Error:", e.message);
    say("loginMessage", "మళ్లీ Login చేయండి: " + e.message);
  }
}

restoreSession();


// Close renderOrders() function
}

// Login button connection
$("loginButton").addEventListener("click", login);

$("password").addEventListener("keydown", event => {
  if (event.key === "Enter") login();
});

// Dashboard button connections
$("onlineButton").addEventListener("click", () => setOnline(true));
$("offlineButton").addEventListener("click", () => setOnline(false));
$("assignButton").addEventListener("click", assignNearest);
$("refreshButton").addEventListener("click", loadOrders);

// Logout
async function logout() {
  try {
    if (currentOrders.some(item => activeStatus(item.status))) {
      alert("Active Orders ఉన్నప్పుడు Logout చేయలేరు. ముందుగా వాటిని పూర్తి చేయండి.");
      return;
    }

    stopAutoAssignment();
    stopOrderUpdates();
    stopGps();

    if (isOnline) {
      await callRpc("agent_set_availability", { p_is_available: false });
    }

    await supabase.auth.signOut();

    agent = null;
    currentOrders = [];
    isOnline = false;
    showDashboard(false);
    say("loginMessage", "Logout విజయవంతమైంది.");
  } catch (error) {
    alert("Logout సమస్య: " + error.message);
  }
}

$("logoutButton").addEventListener("click", logout);

// Restore a previously authenticated session when the page opens
async function restoreSession() {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;

    if (!data.session || !data.session.user) {
      showDashboard(false);
      return;
    }

    await loadAgent(data.session.user.id);
    showDashboard(true);
    await loadOrders();
    startOrderUpdates();

    if (agent && agent.is_available) {
      await startGps();
      startAutoAssignment();
    }

    say("availabilityMessage", "మునుపటి Login తిరిగి ప్రారంభమైంది.");
  } catch (error) {
    console.error("Session restore error:", error);
    agent = null;
    showDashboard(false);
    say("loginMessage", "Session సమస్య: " + error.message);
  }
}

// Keep the screen in sync when Supabase signs the user out
supabase.auth.onAuthStateChange(event => {
  if (event === "SIGNED_OUT") {
    stopAutoAssignment();
    stopOrderUpdates();
    stopGps();
    agent = null;
    currentOrders = [];
    isOnline = false;
    showDashboard(false);
  }
});

// Update order age text every minute
setInterval(updateOrderAges, 60000);

// Start the app
restoreSession();