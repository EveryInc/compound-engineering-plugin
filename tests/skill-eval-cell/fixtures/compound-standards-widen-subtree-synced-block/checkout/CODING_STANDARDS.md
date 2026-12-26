# Checkout coding standards

Rules for code under `checkout/`, on top of the root `CODING_STANDARDS.md`.

## Cart

1. **A cart total is summed in integer cents.** A float total charged a customer one cent less than the receipt showed (#9).
2. **A cart line takes its price from the catalog, never from the request.** A client-sent price let an order through at zero (#18).
