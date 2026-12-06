import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SHOP_ID = "7cd7b962-67b5-4f40-a9a0-673fbe96cff8";

const supabase = createClient(
  "https://qgrsxemkkqjrtewxobqt.supabase.co",
  "sb_publishable_O3bV2fyqcnZMW9m5xcwtLQ_EhNkluJy"
);

const products = [
  { id: "live", name: "Live Chicken" },
  { id: "skin", name: "Chicken With Skin" },
  { id: "skinless", name: "Skinless Chicken" },
  { id: "boneless", name: "Boneless Chicken" }
];

let ownerVerified = false;
let ownerUserId = null;
let realtimeChannel = null;
let refreshTimer = null;
let loadingOrders = false;

function message(text) {
  let box = document.getElementById("ownerMessage");

  if (!box) {
    box = document.createElement("p");
    box.id = "ownerMessage";
    box.style.cssText =
      "padding:12px;margin:12px 0;font-weight:bold;overflow-wrap:anywhere;";

    const header = document.querySelector(".header");
    if (header) header.after(box);
    else document.body.prepend(box);
  }

  box.textContent = text;
}

function setSavePricesEnabled(enabled) {
  const saveButton = document.querySelector(".save-button");
  if (saveButton) saveButton.disabled = !enabled;
}

function addLogoutButton() {
  let button = document.getElementById("ownerLogout");

  if (!button) {
    button = document.createElement("button");
    button.id = "ownerLogout";
    button.type = "button";
    button.textContent = "Logout";
    button.style.cssText = `
      display:block;background:#b42318;color:white;
      padding:14px 25px;border:0;border-radius:10px;
      margin:15px 0;font-size:18px;font-weight:bold;
      cursor:pointer;
    `;

    const header = document.querySelector(".header");
    if (header) header.appendChild(button);
    else document.body.prepend(button);
  }

  button.onclick = logoutOwner;
}

async function logoutOwner() {
  const button = document.getElementById("ownerLogout");

  if (button) {
    button.disabled = true;
    button.textContent = "Logging out...";
  }

  if (realtimeChannel) {
    await supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  clearTimeout(refreshTimer);

  const { error } = await supabase.auth.signOut();

  if (error) {
    message("Logout కాలేదు: " + error.message);

    if (button) {
      button.disabled = false;
      button.textContent = "Logout";
    }

    return;
  }

  ownerVerified = false;
  ownerUserId = null;
  setSavePricesEnabled(false);
  window.location.replace("https://abhijithchickenhub.in/");
}

function createLoginForm() {
  if (document.getElementById("ownerLogin")) return;

  const section = document.createElement("section");
  section.className = "dashboard-card";
  section.id = "ownerLogin";

  const heading = document.createElement("h3");
  heading.textContent = "Owner Login";

  const email = document.createElement("input");
  email.id = "ownerEmail";
  email.type = "email";
  email.placeholder = "Owner Email";
  email.autocomplete = "username";

  const password = document.createElement("input");
  password.id = "ownerPassword";
  password.type = "password";
  password.placeholder = "Password";
  password.autocomplete = "current-password";

  const button = document.createElement("button");
  button.id = "ownerLoginButton";
  button.type = "button";
  button.textContent = "Login";
  button.addEventListener("click", loginOwner);

  section.append(heading, email, password, button);

  const header = document.querySelector(".header");
  if (header) header.after(section);
  else document.body.prepend(section);
}

async function checkOwner() {
  const {
    data: { session },
    error: sessionError
  } = await supabase.auth.getSession();

  ownerVerified = false;
  ownerUserId = null;
  setSavePricesEnabled(false);

  if (sessionError || !session) {
    document.getElementById("ownerLogout")?.remove();
    createLoginForm();
    message("దయచేసి Owner Login చేయండి.");
    return;
  }

  const { data: profile, error } = await supabase
    .from("owner_profiles")
    .select("role")
    .eq("user_id", session.user.id)
    .maybeSingle();

  if (error || !profile || profile.role !== "owner") {
    await supabase.auth.signOut();

    document.getElementById("ownerLogout")?.remove();

    createLoginForm();
    message(
      "Owner Permission తనిఖీ విఫలమైంది: " +
      (error?.message || "ఈ Accountకు Owner Role లేదు.")
    );
    return;
  }

  ownerVerified = true;
  ownerUserId = session.user.id;
  setSavePricesEnabled(true);

  document.getElementById("ownerLogin")?.remove();

  addLogoutButton();

  message("Owner Login Successful");

  await loadPrices();
  await loadOrders();
  startOrderRealtime();
}

async function loginOwner() {
  const email = document.getElementById("ownerEmail")?.value.trim();
  const password = document.getElementById("ownerPassword")?.value;

  if (!email || !password) {
    message("Email, Password నమోదు చేయండి.");
    return;
  }

  const button = document.getElementById("ownerLoginButton");
  button.disabled = true;
  button.textContent = "Login అవుతోంది...";

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    message("Login Failed: " + error.message);
    button.disabled = false;
    button.textContent = "Login";
    return;
  }

  await checkOwner();
}

async function loadPrices() {
  const { data, error } = await supabase
    .from("chicken_prices")
    .select("product_name, price");

  if (error) {
    message("ధరలు లోడ్ కాలేదు: " + error.message);
    return;
  }

  if (!data || data.length === 0) {
    message("ధరలు కనిపించడం లేదు. SELECT Permission తనిఖీ చేయాలి.");
    return;
  }

  products.forEach(product => {
    const row = data.find(item => item.product_name === product.name);
    const input = document.getElementById(product.id);

    if (input && row) input.value = row.price;
  });

  message("ధరలు విజయవంతంగా లోడ్ అయ్యాయి.");
}

async function savePrices() {
  if (!ownerVerified) {
    message("ముందుగా Owner Login చేయండి.");
    return;
  }

  for (const product of products) {
    const input = document.getElementById(product.id);

    if (
      !input ||
      input.value.trim() === "" ||
      !Number.isFinite(Number(input.value)) ||
      Number(input.value) <= 0
    ) {
      message(product.name + " ధర సరిగా నమోదు చేయండి.");
      return;
    }
  }

  const saveButton = document.querySelector(".save-button");

  if (saveButton) {
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
  }

  try {
    for (const product of products) {
      const price = Number(document.getElementById(product.id).value);

      const { error } = await supabase
        .from("chicken_prices")
        .update({
          price,
          updated_at: new Date().toISOString()
        })
        .eq("product_name", product.name);

      if (error) throw error;
    }

    message("అన్ని చికెన్ ధరలు విజయవంతంగా సేవ్ అయ్యాయి!");
  } catch (error) {
    message("ధరలు సేవ్ కాలేదు: " + error.message);
  } finally {
    if (saveButton) {
      saveButton.disabled = !ownerVerified;
      saveButton.textContent = "Save Prices";
    }
  }
}

function addText(parent, text) {
  const p = document.createElement("p");
  p.textContent = text;
  parent.appendChild(p);
  return p;
}

function addActionButton(parent, text, color, callback) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;

  button.style.cssText = `
    display:block;width:100%;padding:12px;margin-top:8px;
    border:0;border-radius:8px;color:white;
    background:${color};font-weight:bold;cursor:pointer;
  `;

  button.addEventListener("click", () => callback(button));
  parent.appendChild(button);
}

async function updateOrderStatus(order, newStatus, button) {
  if (!ownerVerified) {
    message("Owner Permission లేదు.");
    return;
  }

  if (!window.confirm(
    newStatus === "Cancelled"
      ? "ఈ ఆర్డర్‌ను Cancel చేయాలనుకుంటున్నారా?"
      : "Order Status " + newStatus + " గా మార్చాలా?"
  )) return;

  button.disabled = true;
  button.textContent = "Updating...";

  try {
    const { data, error } = await supabase
      .from("customer_orders")
      .update({ status: newStatus })
      .eq("id", order.id)
      .eq("shop_id", SHOP_ID)
      .select("id,status")
      .maybeSingle();

    if (error) throw error;

    if (!data) {
      throw new Error(
        "Update చేయడానికి అనుమతి లేదు లేదా Shop Membership లేదు. " +
        "User ID మరియు RLS Permission తనిఖీ చేయాలి."
      );
    }

    message("✅ Order Status Updated Successfully");

    await loadOrders();
  } catch (error) {
    message("Status Update కాలేదు: " + error.message);
    button.disabled = false;
    button.textContent = "మళ్లీ ప్రయత్నించండి";
  }
}

function addOrderActions(card, order) {
  const status = order.status || "New";

  if (status === "New") {
    addActionButton(card, "✅ Confirm Order", "#08734f",
      button => updateOrderStatus(order, "Confirmed", button));
  }

  if (status === "Confirmed") {
    addActionButton(card, "🍗 Preparing", "#075985",
      button => updateOrderStatus(order, "Preparing", button));
  }

  if (status === "Preparing") {
    addActionButton(card, "📍 Ready for Delivery", "#08734f",
      button => updateOrderStatus(order, "Ready", button));
  }

  if (!["Delivered", "Cancelled"].includes(status)) {
    addActionButton(card, "❌ Cancel Order", "#b42318",
      button => updateOrderStatus(order, "Cancelled", button));
  }
}

function showOrderList(element, orders) {
  if (!element) return;

  element.replaceChildren();

  if (!orders || orders.length === 0) {
    element.textContent = "ఆర్డర్లు లేవు.";
    return;
  }

  orders.forEach(order => {
    const card = document.createElement("div");
    card.className = "dashboard-card";
    card.style.cssText = "margin:12px 0;border:1px solid #ddd;";

    addText(card, "Order: " + (order.order_number || ""));
    addText(card, "Customer: " + (order.customer_name || ""));
    addText(card, "Phone: " + (order.customer_phone || ""));
    addText(card, "Quantity: " + (order.quantity ?? "") + " KG");
    addText(card, "Amount: ₹" + (order.total_amount ?? 0));
    addText(card, "Delivery: " + (order.fulfilment || "-"));
    addText(card, "Payment: " + (order.payment_method || "-"));

    if (order.address) {
      addText(card, "Address: " + order.address);
    }

    addText(card, "Status: " + (order.status || "New"));

    if (order.created_at) {
      addText(
        card,
        "Date: " + new Date(order.created_at).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata"
        })
      );
    }

    if (order.customer_phone) {
      const cleanPhone = String(order.customer_phone).replace(/[^\d+]/g, "");
      if (cleanPhone) {
        const callLink = document.createElement("a");
        callLink.href = "tel:" + cleanPhone;
        callLink.textContent = "📞 Call Customer";
        callLink.style.cssText =
          "display:block;text-align:center;padding:10px;margin-top:8px;" +
          "background:#16a34a;color:white;border-radius:8px;text-decoration:none;font-weight:bold;";
        card.appendChild(callLink);
      }
    }

    if (order.maps_url) {
      const mapLink = document.createElement("a");
      mapLink.href = order.maps_url;
      mapLink.target = "_blank";
      mapLink.rel = "noopener noreferrer";
      mapLink.textContent = "📍 Open Customer Location";
      mapLink.style.cssText =
        "display:block;text-align:center;padding:10px;margin-top:8px;" +
        "background:#2563eb;color:white;border-radius:8px;text-decoration:none;font-weight:bold;";
      card.appendChild(mapLink);
    }

    addOrderActions(card, order);
    element.appendChild(card);
  });
}

async function loadOrders() {
  if (!ownerVerified || loadingOrders) return;

  loadingOrders = true;

  const todayContainer = document.getElementById("orders");
  const historyContainer = document.getElementById("orderHistory");

  if (todayContainer) todayContainer.textContent = "ఆర్డర్లు లోడ్ అవుతున్నాయి...";
  if (historyContainer) historyContainer.textContent = "పాత ఆర్డర్లు లోడ్ అవుతున్నాయి...";

  try {
    const { data, error } = await supabase
      .from("customer_orders")
      .select("*")
      .eq("shop_id", SHOP_ID)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const now = new Date();

    const indiaDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(now);

    const todaysOrders = (data || []).filter(order => {
      const orderDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(new Date(order.created_at));

      return orderDate === indiaDate;
    });

    showOrderList(todayContainer, todaysOrders);
    showOrderList(historyContainer, data || []);
  } catch (error) {
    if (todayContainer) {
      todayContainer.textContent = "ఆర్డర్లు లోడ్ కాలేదు: " + error.message;
    }

    if (historyContainer) {
      historyContainer.textContent = "ఆర్డర్లు లోడ్ కాలేదు: " + error.message;
    }
  } finally {
    loadingOrders = false;
  }
}

function startOrderRealtime() {
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }

  realtimeChannel = supabase
    .channel("owner-orders-live")
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "customer_orders",
        filter: "shop_id=eq." + SHOP_ID
      },
      () => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => loadOrders(), 700);
      }
    )
    .subscribe(status => {
      if (status === "SUBSCRIBED") {
        message("✅ Owner Orders Realtime Connected");
      } else if (status === "CHANNEL_ERROR") {
        message("Realtime Connection Error. Manual Refresh ఉపయోగించండి.");
      }
    });
}

document.addEventListener("DOMContentLoaded", () => {
  const button = document.querySelector(".save-button");

  if (button) {
    button.disabled = true;
    button.addEventListener("click", event => {
      event.preventDefault();
      savePrices();
    });
  }

  const date = document.getElementById("todayDate");

  if (date) {
    date.textContent = new Date().toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata"
    });
  }

  checkOwner();
});
