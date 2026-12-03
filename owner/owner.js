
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

function message(text) {
  let box = document.getElementById("ownerMessage");

  if (!box) {
    box = document.createElement("p");
    box.id = "ownerMessage";
    document.body.prepend(box);
  }

  box.textContent = text;
}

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

  document.body.prepend(section);

  document.getElementById("ownerLoginButton")
    .addEventListener("click", loginOwner);
}

async function checkOwner() {
  const { data: { session }, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError || !session) {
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
    createLoginForm();
    message("Owner Permission లేదు. Owner Accountతో Login చేయండి.");
    return;
  }

  document.getElementById("ownerLogin")?.remove();

  message("Owner Login Successful");
  await loadPrices();
}

async function loginOwner() {
  const email = document.getElementById("ownerEmail").value.trim();
  const password = document.getElementById("ownerPassword").value;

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

async function loadPrices() {
  const { data, error } = await supabase
    .from("chicken_prices")
    .select("product_name, price");

  if (error) {
    message("ధరలు లోడ్ కాలేదు: " + error.message);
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

async function savePrices() {
  const { data: { session } } =
    await supabase.auth.getSession();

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
      input.value === "" ||
      !Number.isFinite(Number(input.value)) ||
      Number(input.value) <= 0
    ) {
      message(product.name + " ధర సరిగా నమోదు చేయండి.");
      return;
    }
  }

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

    if (error || !data || data.length === 0) {
      message(
        product.name + " ధర సేవ్ కాలేదు. " +
        (error?.message || "Row లేదా Permission తనిఖీ చేయండి.")
      );
      return;
    }
  }

  message("అన్ని చికెన్ ధరలు విజయవంతంగా సేవ్ అయ్యాయి!");
}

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
