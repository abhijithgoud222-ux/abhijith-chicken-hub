
/* Abhijith Chicken Hub
   Customer Website Functions
*/

// Customer order information
const customerOrder = {
  name: "",
  phone: "",
  product: "",
  quantity: 0,
  address: "",
  paymentMethod: "",
  fulfilment: ""
};

// Validate customer details
function validateCustomerOrder(order) {
  if (!order.name || !order.phone || !order.product) {
    return false;
  }

  if (!order.quantity || order.quantity <= 0) {
    return false;
  }

  return true;
}

// Order status labels
const orderStatuses = [
  "New",
  "Confirmed",
  "Preparing",
  "Ready",
  "Out for Delivery",
  "Delivered",
  "Cancelled"
];

console.log("Customer module ready");
