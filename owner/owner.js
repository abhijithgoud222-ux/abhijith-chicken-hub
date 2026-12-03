
/* ABHIJITH CHICKEN HUB
   OWNER DASHBOARD MODULE
*/

// Dashboard date
function getTodayDate() {
  return new Date().toLocaleDateString("en-IN");
}

// Display today's date
function showDashboardDate() {
  const element = document.getElementById("todayDate");

  if (element) {
    element.textContent = getTodayDate();
  }
}

// Display order information
function displayOrders(orders) {
  const container = document.getElementById("orders");

  if (!container) return;

  if (!orders || orders.length === 0) {
    container.textContent = "ఈరోజు ఆర్డర్లు లేవు";
    return;
  }

  container.innerHTML = "";

  orders.forEach(order => {
    const item = document.createElement("div");
    item.className = "order";

    item.textContent =
      "Order: " + order.order_number +
      " | Customer: " + order.customer_name +
      " | Amount: ₹" + order.total_amount +
      " | Status: " + order.status;

    container.appendChild(item);
  });
}

document.addEventListener("DOMContentLoaded", () => {
  showDashboardDate();
});

console.log("Owner Dashboard module ready");
