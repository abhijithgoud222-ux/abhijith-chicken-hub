
<!doctype html>
<html lang="te">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#064e3b">
<title>Abhijith Chicken Hub | Delivery Partner</title>
<style>
:root{--green:#065f46;--green2:#08734f;--bg:#f2f7f4;--ink:#17352a;--muted:#64756b;--line:#dce9df;--red:#b42318;--blue:#075985}
*{box-sizing:border-box}
body{margin:0;padding:14px;font-family:Arial,sans-serif;background:var(--bg);color:var(--ink)}
.container{max-width:680px;margin:auto}
.header{background:linear-gradient(135deg,#064e3b,#08734f);color:#fff;padding:20px;border-radius:16px;text-align:center}
.card{background:#fff;padding:17px;margin-top:14px;border-radius:14px;box-shadow:0 3px 12px #0000000b}
h2,h3{margin-top:0}
input,select,textarea{width:100%;padding:13px;margin:7px 0;border:1px solid #ccd9d0;border-radius:9px;font-size:16px;background:#fff;color:var(--ink)}
button{width:100%;padding:13px;margin-top:9px;border:0;border-radius:9px;background:var(--green2);color:white;font-size:15px;font-weight:700;cursor:pointer}
button:disabled{opacity:.48;cursor:not-allowed}
.secondary{background:#e5f2eb;color:var(--green)}
.danger{background:var(--red)}
.blue{background:var(--blue)}
.small{font-size:13px;color:var(--muted);line-height:1.5}
.message{font-weight:700;overflow-wrap:anywhere;line-height:1.5}
.order{border:1px solid var(--line);padding:14px;margin-top:12px;border-radius:12px}
.order p{margin:7px 0;overflow-wrap:anywhere}
.status{display:inline-block;padding:5px 9px;border-radius:20px;background:#e5f2eb;color:var(--green);font-weight:700;font-size:13px}
.map{display:block;text-align:center;text-decoration:none;background:#e0f2fe;color:var(--blue);padding:12px;border-radius:9px;margin-top:10px;font-weight:bold}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.grid button{margin-top:6px}
#dashboard{display:none}
.topline{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.order-time{background:#f0fdf4;border:1px solid #bbf7d0;padding:10px;border-radius:9px;margin:10px 0}
.order-time p{margin:4px 0}
.order-age{font-weight:700;color:#08734f}
.amount-warning{color:#b42318;font-weight:700}
@media(max-width:420px){body{padding:9px}.card{padding:14px}.grid{grid-template-columns:1fr}}
</style>
</head>
<body>
<div class="container">

<header class="header">
<h2>🐔 Abhijith Chicken Hub</h2>
<div>Delivery Partner Panel</div>
</header>

<section class="card" id="loginSection">
<h3>Delivery Boy Login</h3>
<input id="email" type="email" autocomplete="username" placeholder="Email Address">
<input id="password" type="password" autocomplete="current-password" placeholder="Password">
<button id="loginButton">Login</button>
<p id="loginMessage" class="message" aria-live="polite"></p>
</section>

<main id="dashboard">

<section class="card">
<div class="topline">
<h3>Welcome, <span id="agentName"></span></h3>
<span id="availabilityBadge" class="status">Offline</span>
</div>

<p id="agentPhone" class="small"></p>

<div class="grid">
<button id="onlineButton">Go Online</button>
<button id="offlineButton" class="danger">Go Offline</button>
</div>

<p id="locationMessage" class="small" aria-live="polite">GPS ఇంకా ప్రారంభం కాలేదు.</p>
<p id="availabilityMessage" class="message" aria-live="polite"></p>

<button id="logoutButton" class="secondary">Logout</button>
</section>

<section class="card">
<h3>My Assigned Orders</h3>

<p class="small">
Onlineలో ఉన్నప్పుడు కొత్త Ready Home Delivery Orders ఆటోమేటిక్‌గా వెతుకుతాం.
గరిష్ఠంగా 3 Active Orders. GPS అవసరం.
</p>

<button id="assignButton">📍 Find Nearest Ready Order (Manual)</button>
<button id="refreshButton" class="secondary">Refresh Orders</button>

<p id="ordersMessage" class="small" aria-live="polite"></p>
<div id="orders">ఆర్డర్లు లోడ్ అవుతున్నాయి...</div>
</section>


      <section class="card">
        <h3>🔎 Customer Order Search</h3>
        <p class="small">కస్టమర్ మొబైల్ నంబర్ లేదా Order Number నమోదు చేయండి.</p>
        <input id="customerSearchInput" type="search" placeholder="Mobile Number / Order Number">
        <button id="customerSearchButton" class="blue" type="button">Search Customer Orders</button>
        <div id="customerSearchResults" aria-live="polite"></div>
        <p class="small">గమనిక: ప్రస్తుతం ఈ Delivery Boy‌కు కేటాయించిన ఆర్డర్లలో మాత్రమే సెర్చ్ జరుగుతుంది.</p>
      </section>

      <section class="card">
        <button id="oldOrdersToggle" class="secondary" type="button">📦 Old Deliveries చూపించు / దాచు</button>
        <div id="oldOrdersPanel" style="display:none">
          <h3>Old Deliveries</h3>
          <div class="grid">
            <button id="todayButton" type="button">Today</button>
            <button id="yesterdayButton" type="button">Yesterday</button>
          </div>
          <label for="oldOrderDate" class="small">తేదీ ఎంచుకోండి</label>
          <input id="oldOrderDate" type="date">
          <input id="oldOrderSearch" type="search" placeholder="Order Number / Customer / Phone">
          <button id="searchOldOrdersButton" class="blue" type="button">Search Old Deliveries</button>
          <p id="oldOrdersMessage" class="small" aria-live="polite"></p>
          <div id="oldOrders"></div>
        </div>
      </section>

</main>
</div>

<script type="module" src="./delivery.js?v=4"></script>
</body>
</html>
