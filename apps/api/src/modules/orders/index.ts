export const ORDERS_MODULE = "orders" as const;
export {
  ordersRouter,
  ORDER_STATUS_TRANSITIONS,
  commitOrderFromPricing,
} from "./orders.routes";
