export const RESERVATIONS_MODULE = "reservations" as const;
export {
  ALLOWED_RESERVATION_TRANSITIONS,
  reservationStore,
} from "./reservations.service";
export { reservationsRouter } from "./reservations.routes";
