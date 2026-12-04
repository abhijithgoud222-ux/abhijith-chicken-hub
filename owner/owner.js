
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

// MESSAGE
function message(text) {
  let box = document.getElementById("ownerMessage");

  if (!box) {
    box = document.createElement("p");
    box.id = "ownerMessage";
    box.style.cssText =
      "padding:12px;margin:12px 0;font-weight:bold;";

    const header = document.querySelector(".header");

    if (header) header.after(box);
    else document.body.prepend(box);
  }

  box.textContent = text;
}

// LOGOUT BUTTON
function addLogoutButton() {
  let button = document.getElementById("ownerLogout");

  if (!button) {
    button = document.createElement("button");
    button.id = "ownerLogout";
    button.textContent = "Logout";

    button.style.cssText = `
      display:block;
      background:#b42318;
      color:white;
      padding:14px 25px;
      border:0;
      border-radius:10px;
      margin:15px 0;
      font-size:18px;
      font-weight:bold;
      cursor:pointer;
    `;

    const header = document.querySelector(".header");

    if (header) header.appendChild(button);
    else document.body.prepend(button);
  }

  button.onclick = logoutOwner;
}

// LOGOUT
async function logoutOwner() {
  const button = document.getElementById("ownerLogout");

  if (button) {
    button.disabled = true;
    button.textContent = "Logging out...";
  }

  const { error } = await supabase.auth.signOut();

  if (error) {
    message("Logout కాలేదు: " + error.message);

    if (button) {
      button.disabled = false;
      button.textContent = "Logout";
    }

    return;
  }

  // Owner page నుండి Main Websiteకి వెళ్లాలి
  window.location.replace("https://abhijithchickenhub.in/");
}

// LOGIN FORM
function createLoginForm() {
  if (document.getElementById("ownerLogin")) return;

  const section = document.createElement("section");
  section.className = "dashboard-card";
  section.id = "ownerLogin";

  section.innerHTML = `
    <h3>Owner Login</h3>
    <input id="ownerEmail" type="email" placeholder="Owner Email">
    <input id="ownerPassword" type="password" placeholder="Password">
    <button id="ownerLoginButton">Login</button>
  `;

  const header = document.querySelector(".header");

  if (header) header.after(section);
  else document.body.prepend(section);

  document.getElementById("ownerLoginButton")
    .addEventListener("click", loginOwner);
}

// CHECK OWNER
async function checkOwner() {
  const {
    data: { session },
    error: sessionError
  } = await supabase.auth.getSession();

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

    message("Owner Permission లేదు. Owner Accountతో Login చేయండి.");
    return;
  }

  document.getElementById("ownerLogin")?.remove();

  addLogoutButton();
  message("Owner Login Successful");

  await loadPrices();
  await loadOrders();
}

// LOGIN
async function loginOwner() {
  const email =
    document.getElementById("ownerEmail")?.value.trim();

  const password =
    document.getElementById("ownerPassword")?.value;

  if (!email || !password) {
    message("Email, Password నమోదు చేయండి.");
    return;
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    message("Login Failed: " + error.message);
    return;
  }

  await checkOwner();
}

// LOAD PRICES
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
    const row = data.find(
      item => item.product_name === product.name
    );

    const input = document.getElementById(product.id);

    if (input && row) {
      input.value = row.price;
    }
  });

  message("ధరలు విజయవంతంగా లోడ్ అయ్యాయి.");
}

// SAVE PRICES
async function savePrices() {
  const {
    data: { session }
  } = await supabase.auth.getSession();

  if (!session) {
    message("ముందుగా Owner Login చేయండి.");
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from("owner_profiles")
    .select("role")
    .eq("user_id", session.user.id)
    .maybeSingle();

  if (profileError || !profile || profile.role !== "owner") {
    message("ధరలు మార్చడానికి Owner Permission అవసరం.");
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
      const price = Number(
        document.getElementById(product.id).value
      );

      const { data, error } = await supabase
        .from("chicken_prices")
        .update({
          price,
          updated_at: new Date().toISOString()
        })
        .eq("product_name", product.name)
        .select("product_name");

      if (error) {
        message(product.name + " ధర సేవ్ కాలేదు: " + error.message);
        return;
      }

      if (!data || data.length === 0) {
        message(
          product.name +
          " ధర మారలేదు. UPDATE Permission లేదా Row తనిఖీ చేయాలి."
        );
        return;
      }
    }

    message("అన్ని చికెన్ ధరలు విజయవంతంగా సేవ్ అయ్యాయి!");

  } finally {
    if (saveButton) {
      saveButton.disabled = false;
      saveButton.textContent = "Save Prices";
    }
  }
}

// DISPLAY ORDERS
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

    const details = [
      "Order: " + (order.order_number || ""),
      "Customer: " + (order.customer_name || ""),
      "Phone: " + (order.customer_phone || ""),
      "Quantity: " + (order.quantity ?? ""),
      "Amount: ₹" + (order.total_amount ?? ""),
      "Status: " + (order.status || "New"),
      "Date: " + (
        order.created_at
          ? new Date(order.created_at).toLocaleString("en-IN")
          : ""
      )
    ];

    details.forEach(line => {
      const p = document.createElement("p");
      p.textContent = line;
      card.appendChild(p);
    });

    element.appendChild(card);
  });
}

// LOAD TODAY'S ORDERS AND HISTORY
async function loadOrders() {
  const todayContainer = document.getElementById("orders");
  const historyContainer = document.getElementById("orderHistory");

  if (todayContainer) {
    todayContainer.textContent = "ఆర్డర్లు లోడ్ అవుతున్నాయి...";
  }

  if (historyContainer) {
    historyContainer.textContent = "పాత ఆర్డర్లు లోడ్ అవుతున్నాయి...";
  }

  const { data, error } = await supabase
    .from("customer_orders")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    if (todayContainer) {
      todayContainer.textContent =
        "ఆర్డర్లు లోడ్ కాలేదు: " + error.message;
    }

    if (historyContainer) {
      historyContainer.textContent =
        "ఆర్డర్లు లోడ్ కాలేదు: " + error.message;
    }

    return;
  }

  const now = new Date();

  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );

  const end = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1
  );

  const todaysOrders = (data || []).filter(order => {
    const date = new Date(order.created_at);
    return date >= start && date < end;
  });

  showOrderList(todayContainer, todaysOrders);
  showOrderList(historyContainer, data || []);
}

// PAGE START
document.addEventListener("DOMContentLoaded", () => {
  const button = document.querySelector(".save-button");

  if (button) {
    button.disabled = false;
    button.addEventListener("click", savePrices);
  }

  const date = document.getElementById("todayDate");

  if (date) {
    date.textContent = new Date().toLocaleDateString("en-IN");
  }

  checkOwner();
});