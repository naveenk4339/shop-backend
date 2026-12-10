# shop-backend

Node.js (Express + SQLite) API for the shop. Used by [shop-frontend](https://github.com/naveenk4339/shop-frontend).

Stores users, login sessions, carts, and paid orders. Payments are **simulated**; no real money moves.

## Run

```bash
npm install
npm start          # or: npm run dev  (restarts on file changes)
```

The API listens on http://localhost:4000. Check it with `curl http://localhost:4000/api/health`.

A demo account is created on start outside production by default: `demo@shop.com` / `demo123`.

## Sign-in protection

After 5 wrong passwords for the same email within 15 minutes, `POST /api/login` refuses that email for 15 minutes with **429** and a `Retry-After` header ("Too many failed sign-in attempts. Try again in 15 minutes."), even if the next password is right. A successful sign-in resets the count. The count is kept in memory (`src/loginLimiter.js`), so it resets when the server restarts; a multi-server deployment would need a shared store.

## Tests

```bash
npm test
```

Uses Node's built-in test runner (no extra packages):

- `test/payment.test.js`: card validation (Luhn checksum, expiry, CVV, brands), the simulated gateway and order ids
- `test/api.test.js`: starts the real server on a spare port with a throwaway database and checks sign-in, cart limits, and checkout: empty cart, invalid card, declined card, approved payment with the total computed on the server, order privacy and logout
- `test/saved.api.test.js`: Save for later: moving items between cart and saved list (quantity kept, 10-item cap), delete, ordering, privacy between shoppers, and that checkout leaves saved items alone

## Configuration

| Variable         | Default                  | Purpose                                                      |
| ---------------- | ------------------------ | ------------------------------------------------------------ |
| `PORT`           | `4000`                   | Port to listen on                                            |
| `DB_PATH`        | `./shop.db`              | SQLite database file (created automatically)                 |
| `CORS_ORIGIN`    | `http://localhost:5173`  | Frontend address(es) allowed to call the API; comma-separated, or `*` |
| `SEED_DEMO_USER` | `false` with `NODE_ENV=production`, `true` otherwise | Set to `false` to disable demo sign-in and revoke existing demo sessions |

## API

Authenticated routes need `Authorization: Bearer <token>` (the token comes from login/register).
Sessions expire 24 hours after login or registration. SQLite stores a SHA-256 hash of each token.
On startup, unexpired sessions from older databases are converted to hashes without changing the client token.

| Method | Path                    | Auth | Description                                    |
| ------ | ----------------------- | ---- | ---------------------------------------------- |
| GET    | `/api/health`           | no   | Health check                                   |
| POST   | `/api/register`         | no   | `{ email, password }` → `{ token, user }`      |
| POST   | `/api/login`            | no   | `{ email, password }` → `{ token, user }`      |
| POST   | `/api/logout`           | yes  | Ends the session                               |
| GET    | `/api/me`               | yes  | Current user                                   |
| GET    | `/api/products`         | no   | All products (name, category, price, listPrice, rating, reviewCount, highlights) |
| GET    | `/api/cart`             | yes  | Current user's cart                            |
| PUT    | `/api/cart/:productId`  | yes  | `{ qty }` sets quantity 0–10 (0 removes)       |
| DELETE | `/api/cart`             | yes  | Empties the cart                               |
| GET    | `/api/saved`            | yes  | Items saved for later                          |
| POST   | `/api/saved/:productId` | yes  | Move an item from the cart to saved, keeping its quantity → `{ cart, saved }` |
| POST   | `/api/saved/:productId/move-to-cart` | yes | Move a saved item back to the cart with its quantity (max 10) → `{ cart, saved }` |
| DELETE | `/api/saved/:productId` | yes  | Remove an item from saved → `{ cart, saved }`  |
| POST   | `/api/checkout`         | yes  | `{ card: { name, number, expiry, cvv }, couponCode? }` → saved order |
| POST   | `/api/coupons/check`    | yes  | `{ code }` → `{ code, label, subtotal, discount, total }` for the current cart; 400 if invalid |
| GET    | `/api/orders`           | yes  | Current user's orders                          |
| GET    | `/api/orders/:orderId`  | yes  | One order with its items                       |
| POST   | `/api/orders/:orderId/cancel` | yes | Cancel an approved order (simulated refund) → updated order; 409 if already cancelled |

### Test cards

| Card number           | Result   |
| --------------------- | -------- |
| `4242 4242 4242 4242` | Approved |
| `4000 0000 0000 0002` | Declined |

## Promo codes

| Code       | Discount                     |
| ---------- | ---------------------------- |
| `SAVE10`   | 10% off the order            |
| `WELCOME5` | $5 off orders of $25 or more |

Codes aren't case-sensitive. `POST /api/coupons/check` `{ code }` checks a code against the signed-in shopper's cart and returns the discount and new total. `POST /api/checkout` accepts an optional `couponCode`; the discount is worked out on the server and the order stores `coupon_code` and `discount_cents` (added automatically to existing databases). Orders now also return `subtotal`, `discount` and `couponCode`; `totalAmount` is still the amount charged.

## Database

SQLite tables: `users`, `sessions`, `products`, `cart_items`, `saved_items`, `orders`, `order_items`.
Amounts are stored in cents. Only the card brand and last 4 digits are saved, never the full number or CVV.

## Structure

```
src/
  index.js     API routes
  db.js        tables and sample products
  auth.js      password hashing, sessions, demo account
  payment.js   card validation and simulated payment
  loginLimiter.js  limit on repeated failed sign-ins
```

## Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) runs `npm ci` and `npm test` on Node 22 for every pull request and every push to `main`. The result shows as a check on each pull request.
