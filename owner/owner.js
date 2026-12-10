import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SHOP_ID = "7cd7b962-67b5-4f40-a9a0-673fbe96cff8";
const STORAGE_KEY_ACTIVE_BOY = "ach_active_delivery_boy";
const STORAGE_KEY_SAVED_BOYS = "ach_saved_delivery_boys";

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

let productNamesById = {};
let ownerVerified = false;
let ownerUserId = null;
let realtimeChannel = null;
let refreshTimer = null;
let loadingOrders = false;
let currentShopOpen = true;

function normalizeIndianPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return "91" + digits;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    return digits;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))) {
    return "91" + digits.slice(1);
  }
  return null;
}

function getActiveDeliveryBoy() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_ACTIVE_BOY) || "null");
    if (saved && saved.phone) return saved;
  } catch {}
  return null;
}

function getSavedDeliveryBoys() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY_SAVED_BOYS) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveDeliveryBoy(name, rawPhone) {
  const normalized = normalizeIndianPhone(rawPhone);
  if (!normalized) return null;

  const cleanName = (name || "Delivery Boy").trim();
  const boy = { name: cleanName, phone: normalized };
  localStorage.setItem(STORAGE_KEY_ACTIVE_BOY, JSON.stringify(boy));

  const list = getSavedDeliveryBoys().filter(item => item.phone !== normalized);
  list.unshift(boy);
  localStorage.setItem(STORAGE_KEY_SAVED_BOYS, JSON.stringify(list.slice(0, 8)));

  return boy;
}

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

// Shop Open / Closed Toggle Card
async function loadShopStatus() {
  const { data } = await supabase
    .from("shop_status")
    .select("is_open")
    .eq("shop_id", SHOP_ID)
    .maybeSingle();

  currentShopOpen = data ? Boolean(data.is_open) : true;
  renderShopStatusCard();
}

function renderShopStatusCard() {
  let box = document.getElementById("shopStatusCard");
  if (!box) {
    box = document.createElement("section");
    box.id = "shopStatusCard";
    box.className = "dashboard-card";
    const main = document.querySelector("main");
    if (main) main.prepend(box);
  }

  box.style.cssText = currentShopOpen
    ? "background:#ecfdf5;border:2px solid #059669;margin:14px 0;padding:16px;border-radius:14px;"
    : "background:#fef2f2;border:2px solid #dc2626;margin:14px 0;padding:16px;border-radius:14px;";

  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
      <div>
        <h3 style="margin:0 0 4px;color:${currentShopOpen ? "#065f46" : "#991b1b"};">
          ${currentShopOpen ? "🟢 షాప్ ఇప్పుడు OPEN లో ఉంది" : "🔴 షాప్ ఇప్పుడు CLOSED లో ఉంది"}
        </h3>
        <p style="margin:0;font-size:13px;color:${currentShopOpen ? "#047857" : "#b91c1c"};">
          ${currentShopOpen ? "కస్టమర్లు ఇప్పుడు ఆర్డర్లు పెట్టుకోవచ్చు." : "కస్టమర్లకు స్టాక్ అయిపోయింది / షాప్ క్లోజ్ అని కనిపిస్తుంది."}
        </p>
      </div>
      <button type="button" id="toggleShopStatusBtn" style="padding:12px 18px;border:0;border-radius:10px;background:${currentShopOpen ? "#b42318" : "#08734f"};color:#fff;font-size:15px;font-weight:bold;cursor:pointer;">
        ${currentShopOpen ? "🔴 Close Shop" : "🟢 Open Shop"}
      </button>
    </div>
  `;

  box.querySelector("#toggleShopStatusBtn").addEventListener("click", async () => {
    const btn = box.querySelector("#toggleShopStatusBtn");
    const nextState = !currentShopOpen;
    btn.disabled = true;
    btn.textContent = "Updating...";

    const { error } = await supabase
      .from("shop_status")
      .upsert({
        shop_id: SHOP_ID,
        is_open: nextState,
        updated_at: new Date().toISOString()
      });

    if (error) {
      message("❌ Shop Status మారలేదు: " + error.message);
      btn.disabled = false;
      return;
    }

    currentShopOpen = nextState;
    renderShopStatusCard();
    message(nextState ? "✅ షాప్ OPEN చేయబడింది!" : "🔴 షాప్ CLOSED చేయబడింది!");
  });
}

// WhatsApp Rate Card Share Button
function addSharePriceCardButton() {
  if (document.getElementById("shareRateCardBtn")) return;
  const saveBtn = document.querySelector(".save-button");
  if (!saveBtn) return;

  const shareBtn = document.createElement("button");
  shareBtn.id = "shareRateCardBtn";
  shareBtn.type = "button";
  shareBtn.textContent = "📲 Share Today's Price Card on WhatsApp";
  shareBtn.style.cssText = `
    display:block;width:100%;padding:13px;margin-top:10px;
    border:0;border-radius:10px;background:#128c7e;color:#fff;
    font-size:16px;font-weight:bold;cursor:pointer;
  `;

  shareBtn.addEventListener("click", () => {
    const todayStr = new Date().toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      year: "numeric"
    });

    const liveP = document.getElementById("live")?.value || "-";
    const skinP = document.getElementById("skin")?.value || "-";
    const skinlessP = document.getElementById("skinless")?.value || "-";
    const bonelessP = document.getElementById("boneless")?.value || "-";

    const cardText =
`🐔 *ABHIJITH CHICKEN HUB* 🐔
📅 *Today's Fresh Chicken Rates (${todayStr})*

🍗 *Live Chicken:* ₹${liveP} / KG
🍗 *Chicken With Skin:* ₹${skinP} / KG
🍗 *Skinless Chicken:* ₹${skinlessP} / KG
🍗 *Boneless Chicken:* ₹${bonelessP} / KG

✨ *మీకు నచ్చిన కటింగ్ ఆప్షన్లు:*
✅ Leg Side / Body Side
✅ Small / Medium / Biryani Cut
✅ With or Without Liver & Gizzard
✅ Home Delivery & Shop Pickup Available

🛒 *ఇప్పుడే ఆన్‌లైన్‌లో ఆర్డర్ చేయండి:*
👉 https://abhijithchickenhub.in`;

    const waUrl = "https://wa.me/?text=" + encodeURIComponent(cardText);
    window.open(waUrl, "_blank");
  });

  saveBtn.after(shareBtn);
}

function renderDeliveryBoySettings() {
  let box = document.getElementById("deliveryBoySettingsCard");
  if (!box) {
    box = document.createElement("section");
    box.id = "deliveryBoySettingsCard";
    box.className = "dashboard-card";
    box.style.cssText =
      "background:#fffbeb;border:2px solid #f59e0b;margin:14px 0;padding:16px;border-radius:14px;";
    const statusCard = document.getElementById("shopStatusCard");
    if (statusCard) {
      statusCard.after(box);
    } else {
      const main = document.querySelector("main");
      if (main) main.prepend(box);
    }
  }

  const activeBoy = getActiveDeliveryBoy();
  const savedBoys = getSavedDeliveryBoys();
  const activeDisplay = activeBoy
    ? `${activeBoy.name} (+${activeBoy.phone.slice(0, 2)} ${activeBoy.phone.slice(2)})`
    : "ఇంకా సెట్ చేయలేదు (కింద సెట్ చేయండి)";

  box.innerHTML = `
    <h3 style="margin:0 0 6px;color:#92400e;">🚴 Delivery Boy WhatsApp Number</h3>
    <p style="margin:0 0 10px;font-size:13px;color:#78350f;">
      ప్రస్తుతం సెట్ చేసిన నంబర్: <strong id="activeBoyLabel" style="color:#065f46;">${activeDisplay}</strong>
    </p>

    <button type="button" id="pickContactBtn" style="width:100%;padding:12px;margin-bottom:10px;border:0;border-radius:10px;background:#075985;color:#fff;font-size:15px;font-weight:bold;cursor:pointer;">
      📇 ఫోన్ కాంటాక్ట్స్ నుండి ఎంచుకోండి (Pick from Contacts)
    </button>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
      <input id="deliveryBoyNameInput" type="text" placeholder="డెలివరీ బాయ్ పేరు" value="${activeBoy ? activeBoy.name : ""}" style="width:100%;padding:11px;border:1px solid #fcd34d;border-radius:8px;font-size:15px;">
      <input id="deliveryBoyPhoneInput" type="tel" maxlength="13" placeholder="10 అంకెల నంబర్" value="${activeBoy ? activeBoy.phone.slice(2) : ""}" style="width:100%;padding:11px;border:1px solid #fcd34d;border-radius:8px;font-size:15px;">
    </div>

    <button type="button" id="saveDeliveryBoyBtn" style="width:100%;padding:12px;border:0;border-radius:10px;background:#08734f;color:#fff;font-size:15px;font-weight:bold;cursor:pointer;">
      ✅ Save Delivery Boy Number
    </button>

    <p id="deliveryBoyStatus" style="margin:8px 0 0;font-size:13px;font-weight:bold;color:#065f46;"></p>
    <div id="savedBoysChips" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;"></div>
  `;

  const chipsDiv = box.querySelector("#savedBoysChips");
  savedBoys.forEach(b => {
    const chip = document.createElement("button");
    chip.type = "button";
    const isCurrent = activeBoy && activeBoy.phone === b.phone;
    chip.textContent = (isCurrent ? "✓ " : "") + b.name + " (" + b.phone.slice(2) + ")";
    chip.style.cssText = `
      padding:6px 10px;border-radius:20px;font-size:12px;font-weight:bold;cursor:pointer;
      border:1px solid #f59e0b;background:${isCurrent ? "#065f46" : "#fff"};color:${isCurrent ? "#fff" : "#78350f"};
    `;
    chip.addEventListener("click", () => {
      saveDeliveryBoy(b.name, b.phone);
      renderDeliveryBoySettings();
      loadOrders();
    });
    chipsDiv.appendChild(chip);
  });

  box.querySelector("#pickContactBtn").addEventListener("click", async () => {
    const statusEl = box.querySelector("#deliveryBoyStatus");
    if ("contacts" in navigator && "ContactsManager" in window) {
      try {
        const contacts = await navigator.contacts.select(["name", "tel"], { multiple: false });
        if (contacts && contacts.length > 0) {
          const picked = contacts[0];
          const cName = (picked.name && picked.name[0]) || "Delivery Boy";
          const cTel = (picked.tel && picked.tel[0]) || "";
          const saved = saveDeliveryBoy(cName, cTel);
          if (saved) {
            renderDeliveryBoySettings();
            box.querySelector("#deliveryBoyStatus").textContent =
              "✅ కాంటాక్ట్ సేవ్ అయింది: " + saved.name + " (" + saved.phone.slice(2) + ")";
            loadOrders();
          } else {
            statusEl.style.color = "#b42318";
            statusEl.textContent = "ఈ కాంటాక్ట్‌లో సరైన 10 అంకెల మొబైల్ నంబర్ లేదు.";
          }
        }
      } catch (err) {
        statusEl.style.color = "#b42318";
        statusEl.textContent = "కాంటాక్ట్ తీసుకోలేకపోయాం. కింద నంబర్ టైప్ చేసి Save నొక్కండి.";
      }
    } else {
      statusEl.style.color = "#92400e";
      statusEl.textContent =
        "ఈ బ్రౌజర్‌లో డైరెక్ట్ కాంటాక్ట్ లిస్ట్ సపోర్ట్ లేదు. కింద పేరు మరియు 10 అంకెల నంబర్ టైప్ చేసి Save నొక్కండి.";
      box.querySelector("#deliveryBoyPhoneInput").focus();
    }
  });

  box.querySelector("#saveDeliveryBoyBtn").addEventListener("click", () => {
    const nameVal = box.querySelector("#deliveryBoyNameInput").value.trim();
    const phoneVal = box.querySelector("#deliveryBoyPhoneInput").value.trim();
    const statusEl = box.querySelector("#deliveryBoyStatus");

    const saved = saveDeliveryBoy(nameVal || "Delivery Boy", phoneVal);
    if (!saved) {
      statusEl.style.color = "#b42318";
      statusEl.textContent = "దయచేసి సరైన 10 అంకెల మొబైల్ నంబర్ నమోదు చేయండి.";
      return;
    }

    renderDeliveryBoySettings();
    box.querySelector("#deliveryBoyStatus").textContent =
      "✅ సేవ్ అయింది! ఇకపై ఆర్డర్లు " + saved.name + " (" + saved.phone.slice(2) + ") నంబర్‌కు వెళ్తాయి.";
    loadOrders();
  });
}

async function loadProductNames() {
  const { data } = await supabase.from("products").select("id, name");
  productNamesById = {};
  (data || []).forEach(row => {
    productNamesById[row.id] = row.name;
  });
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
  await loadShopStatus();
  renderDeliveryBoySettings();
  addSharePriceCardButton();

  message("Owner Login Successful");

  await loadProductNames();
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

      const { error } = await supabase.rpc("owner_update_chicken_price", {
        p_product_name: product.name,
        p_price: price
      });

      if (error) throw error;
    }

    await loadPrices();
    message("✅ అన్ని చికెన్ ధరలు విజయవంతంగా సేవ్ అయ్యాయి!");
  } catch (error) {
    message("❌ ధరలు సేవ్ కాలేదు: " + error.message);
  } finally {
    if (saveButton) {
      saveButton.disabled = !ownerVerified;
      saveButton.textContent = "Save Prices";
    }
  }
}

function renderDailySummary(todaysOrders) {
  let summaryBox = document.getElementById("dailySalesSummary");
  if (!summaryBox) {
    summaryBox = document.createElement("section");
    summaryBox.id = "dailySalesSummary";
    summaryBox.className = "dashboard-card";
    summaryBox.style.cssText =
      "background:linear-gradient(135deg,#ecfdf5,#d1fae5);border:2px solid #10b981;margin:14px 0;";
    const settingsCard = document.getElementById("deliveryBoySettingsCard");
    if (settingsCard) {
      settingsCard.after(summaryBox);
    } else {
      const main = document.querySelector("main");
      if (main) main.prepend(summaryBox);
    }
  }

  const validOrders = (todaysOrders || []).filter(
    o => !String(o.status || "").toLowerCase().includes("cancel")
  );

  let totalKg = 0;
  let totalRevenue = 0;
  let cashTotal = 0;
  let upiTotal = 0;

  validOrders.forEach(o => {
    const qty = Number(o.quantity) || 0;
    const amt = Number(o.total_amount) || 0;
    totalKg += qty;
    totalRevenue += amt;
    if (String(o.payment_method || "").toUpperCase() === "UPI") {
      upiTotal += amt;
    } else {
      cashTotal += amt;
    }
  });

  summaryBox.innerHTML = `
    <h3 style="margin:0 0 10px;color:#064e3b">📊 ఈరోజు సేల్స్ & లెక్కల రిపోర్ట్</h3>
    <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;font-size:14px;">
      <div style="background:#fff;padding:12px;border-radius:12px;border:1px solid #a7f3d0;">
        <div style="color:#52645a;font-size:12px;">మొత్తం ఆర్డర్లు</div>
        <div style="font-size:20px;font-weight:800;color:#064e3b;">${validOrders.length}</div>
      </div>
      <div style="background:#fff;padding:12px;border-radius:12px;border:1px solid #a7f3d0;">
        <div style="color:#52645a;font-size:12px;">అమ్ముడైన చికెన్</div>
        <div style="font-size:20px;font-weight:800;color:#064e3b;">${totalKg.toFixed(1)} KG</div>
      </div>
      <div style="background:#fff;padding:12px;border-radius:12px;border:1px solid #a7f3d0;">
        <div style="color:#52645a;font-size:12px;">💵 Cash కలెక్షన్</div>
        <div style="font-size:18px;font-weight:800;color:#047857;">₹${cashTotal.toLocaleString("en-IN")}</div>
      </div>
      <div style="background:#fff;padding:12px;border-radius:12px;border:1px solid #a7f3d0;">
        <div style="color:#52645a;font-size:12px;">📱 UPI కలెక్షన్</div>
        <div style="font-size:18px;font-weight:800;color:#1d4ed8;">₹${upiTotal.toLocaleString("en-IN")}</div>
      </div>
    </div>
    <div style="margin-top:10px;background:#064e3b;color:#fff;padding:12px 14px;border-radius:12px;display:flex;justify-content:space-between;align-items:center;">
      <span style="font-weight:700;">ఈరోజు మొత్తం సేల్:</span>
      <span style="font-size:22px;font-weight:900;">₹${totalRevenue.toLocaleString("en-IN")}</span>
    </div>
  `;
}

function buildDeliveryWhatsappUrl(order) {
  const activeBoy = getActiveDeliveryBoy();
  if (!activeBoy || !activeBoy.phone) return null;

  const itemName = productNamesById[order.product_id] || "Chicken";
  const text =
`🚴 *NEW DELIVERY ORDER - ABHIJITH CHICKEN HUB*

*Order No:* ${order.order_number || "-"}
*Customer:* ${order.customer_name || "-"}
*Phone:* ${order.customer_phone || "-"}
*Item:* ${itemName}
*Quantity:* ${order.quantity ?? 0} KG
${order.cutting_details ? `*Cutting:* ${order.cutting_details}\n` : ""}${order.delivery_slot ? `*Delivery Time:* ${order.delivery_slot}\n` : ""}*Total Bill:* ₹${order.total_amount ?? 0}
*Payment:* ${order.payment_method || "-"}
*Delivery Type:* ${order.fulfilment || "-"}
${order.address ? `*Address:* ${order.address}` : ""}
${order.maps_url ? `*Google Maps:* ${order.maps_url}` : ""}

దయచేసి త్వరగా డెలివరీ చేయండి.`;

  return "https://wa.me/" + activeBoy.phone + "?text=" + encodeURIComponent(text);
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

  const activeBoy = getActiveDeliveryBoy();
  const shouldNotifyDelivery = newStatus === "Confirmed" && order.fulfilment !== "Shop Pickup";

  if (shouldNotifyDelivery && !activeBoy) {
    alert("ముందుగా పైన 'Delivery Boy WhatsApp Number' బాక్స్‌లో డెలివరీ బాయ్ నంబర్ ఎంచుకోండి లేదా సేవ్ చేయండి!");
    document.getElementById("deliveryBoyPhoneInput")?.focus();
    return;
  }

  if (!window.confirm(
    newStatus === "Cancelled"
      ? "ఈ ఆర్డర్‌ను Cancel చేయాలనుకుంటున్నారా?"
      : shouldNotifyDelivery
        ? `Order Confirm చేసి ${activeBoy.name} (${activeBoy.phone.slice(2)}) నంబర్‌కు WhatsApp పంపాలా?`
        : "Order Status " + newStatus + " గా మార్చాలా?"
  )) return;

  const waTab = shouldNotifyDelivery ? window.open("about:blank", "_blank") : null;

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
      if (waTab) waTab.close();
      throw new Error(
        "Update చేయడానికి అనుమతి లేదు లేదా Shop Membership లేదు. " +
        "User ID మరియు RLS Permission తనిఖీ చేయాలి."
      );
    }

    message("✅ Order Status Updated Successfully");

    if (shouldNotifyDelivery) {
      const waUrl = buildDeliveryWhatsappUrl(order);
      if (waUrl) {
        if (waTab) {
          waTab.location.href = waUrl;
        } else {
          window.location.href = waUrl;
        }
      } else if (waTab) {
        waTab.close();
      }
    }

    await loadOrders();
  } catch (error) {
    if (waTab) waTab.close();
    message("Status Update కాలేదు: " + error.message);
    button.disabled = false;
    button.textContent = "మళ్లీ ప్రయత్నించండి";
  }
}

function addOrderActions(card, order) {
  const status = order.status || "New";
  const activeBoy = getActiveDeliveryBoy();

  if (status === "New") {
    const label = activeBoy
      ? `✅ Confirm & Send to ${activeBoy.name} (${activeBoy.phone.slice(2)})`
      : "✅ Confirm Order & Send to Delivery Boy";
    addActionButton(card, label, "#08734f",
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

  const activeBoy = getActiveDeliveryBoy();

  orders.forEach(order => {
    const card = document.createElement("div");
    card.className = "dashboard-card";
    card.style.cssText = "margin:12px 0;border:1px solid #ddd;";

    const itemName = productNamesById[order.product_id] || "";

    addText(card, "Order: " + (order.order_number || ""));
    if (itemName) addText(card, "Item: " + itemName);
    addText(card, "Quantity: " + (order.quantity ?? "") + " KG");

    if (order.cutting_details) {
      const cutBadge = document.createElement("p");
      cutBadge.textContent = "🍗 Cutting: " + order.cutting_details;
      cutBadge.style.cssText =
        "background:#fef3c7;color:#92400e;padding:8px 10px;border-radius:8px;font-weight:bold;border:1px solid #f59e0b;";
      card.appendChild(cutBadge);
    }

    if (order.delivery_slot) {
      const slotBadge = document.createElement("p");
      slotBadge.textContent = "⏰ Time Slot: " + order.delivery_slot;
      slotBadge.style.cssText =
        "background:#e0f2fe;color:#075985;padding:8px 10px;border-radius:8px;font-weight:bold;border:1px solid #38bdf8;";
      card.appendChild(slotBadge);
    }

    addText(card, "Customer: " + (order.customer_name || ""));
    addText(card, "Phone: " + (order.customer_phone || ""));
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

    const waBtn = document.createElement("button");
    waBtn.type = "button";
    waBtn.textContent = activeBoy
      ? `📲 Send to ${activeBoy.name} (${activeBoy.phone.slice(2)}) on WhatsApp`
      : "📲 Send to Delivery Boy (WhatsApp)";
    waBtn.style.cssText =
      "display:block;width:100%;text-align:center;padding:10px;margin-top:8px;border:0;" +
      "background:#059669;color:white;border-radius:8px;font-weight:bold;cursor:pointer;";
    waBtn.addEventListener("click", () => {
      const waUrl = buildDeliveryWhatsappUrl(order);
      if (!waUrl) {
        alert("ముందుగా పైన 'Delivery Boy WhatsApp Number' బాక్స్‌లో డెలివరీ బాయ్ నంబర్ సెట్ చేయండి!");
        document.getElementById("deliveryBoyPhoneInput")?.focus();
        return;
      }
      window.open(waUrl, "_blank");
    });
    card.appendChild(waBtn);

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

    renderDailySummary(todaysOrders);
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