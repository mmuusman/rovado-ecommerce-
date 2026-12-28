# 07. API reference

## Database functions

Called as `POST {SUPABASE_URL}/rest/v1/rpc/<name>` with the public key, plus the sign-in token when there is one. Errors carry a `hint` with a stable code and a `message` for people.

### Everyone

| Function | Arguments | Returns |
|---|---|---|
| `get_storefront` | — | Mode, currency, limits, contact details, countries, categories, brands |
| `search_catalog` | `p_query`, `p_category`, `p_brands`, `p_min`, `p_max`, `p_in_stock`, `p_min_rating`, `p_collection`, `p_sort`, `p_limit`, `p_offset`, `p_ids` | Products, total, filters |
| `suggest_products` | `p_query` | Up to a few matches |
| `get_product` | `p_key` (slug or old number) | Product, or null |
| `get_public_offers` | — | Current offers marked public |
| `quote_cart` | `p_items`, `p_country`, `p_region`, `p_shipping_method`, `p_coupon` | Lines, delivery options, tax, total |
| `place_order` | `p_items`, `p_contact`, `p_address`, `p_payment_method` (`demo`, `cod`, `card`), `p_idempotency_key`, `p_expected_total`, … | Order and private link token |
| `get_order` | `p_ref`, `p_token` | Order, for its owner, staff or the token holder |
| `track_order` | `p_ref`, `p_email` | Status only, no address |
| `cancel_order` | `p_ref`, `p_token` | Order |
| `request_return` | `p_ref`, `p_reason`, `p_details`, `p_token` | Request |
| `submit_support_request` | `p_name`, `p_email`, `p_topic`, `p_message`, `p_order_ref` | Reference |
| `track_event` | `p_name`, `p_dedupe_key`, `p_visitor`, `p_product_id` | — (sent only with consent) |

### Signed-in customers

`my_access()`, `export_my_data()`, `request_account_deletion(p_note)`. Profile, addresses, wishlist and own reviews use normal table access under row rules.

### Staff

| Function | Permission | Password check |
|---|---|---|
| `admin_metrics(p_days)` | `metrics.read` | |
| `admin_order(p_id)` | `orders.read` | |
| `admin_update_order(p_id, p_status, p_note, p_carrier, p_tracking_number)` | `orders.fulfil`, or `orders.cancel` to cancel | |
| `admin_add_order_note(p_id, p_body)` | `orders.read` | |
| `admin_resolve_alert(p_alert_id)`, `admin_confirm_cash_received(p_id)`, `admin_update_return(p_id, p_status, p_note)` | `refunds.manage` | |
| `admin_request_refund(p_id, p_amount, p_reason, p_idempotency_key)` | `refunds.manage` | Yes |
| `admin_adjust_stock(p_product_id, p_delta, p_reason)` | `inventory.write` | |
| `admin_moderate_review(p_id, p_status)` | `reviews.moderate` | |
| `admin_retry_order_email(p_id)` | `orders.fulfil` | |
| `admin_customers(p_search, p_limit, p_offset)` | `customers.read` | |
| `admin_set_role(p_user_id, p_role)` | `staff.manage` | Yes |
| `admin_settings()`, `admin_update_settings(p_changes)` | `settings.manage` | To change |

### Payment server only (service key)

`record_payment_event`, `get_payable_order`, `release_expired_reservations`, `claim_order_emails(p_limit)`, `finish_order_email(p_id, p_outcome, p_provider_ref, p_error)`.

### Error codes

`CART_EMPTY` `CART_INVALID` `CART_TOO_LARGE` `STOCK_CHANGED` `PRICE_CHANGED` `COUPON_INVALID` `SHIPPING_UNAVAILABLE` `SHIPPING_CHANGED` `CHECKOUT_INVALID` (with a list of fields) `PAYMENT_METHOD_UNAVAILABLE` `IDEMPOTENCY_CONFLICT` `SIGN_IN_REQUIRED` `RATE_LIMITED` `ORDER_NOT_FOUND` `CANNOT_CANCEL` `NOT_PAYABLE` `RETURN_NOT_ELIGIBLE` `RETURN_WINDOW_CLOSED` `RETURN_EXISTS` `SUPPORT_INVALID` `PRODUCT_NOT_FOUND` `NOT_FOUND` `STOCK_INVALID` `INVALID_TRANSITION` `REFUND_FIRST` `REFUND_INVALID` `REFUND_TOO_LARGE` `NOTHING_TO_REFUND` `SETTINGS_INVALID` `NOT_READY` `MFA_FIRST` `REAUTH_REQUIRED` `SECOND_STEP_REQUIRED` `EMAIL_NOT_RETRYABLE`

## Payment and assistant server

Errors: `{ "error": { "code", "message" } }`. All answers are `no-store`.

| Endpoint | Access | Notes |
|---|---|---|
| `GET /api/health` | Public | Process is running |
| `GET /api/ready` | Public | 200 or 503, with `database`, `payments`, `emails`, `assistant` |
| `POST /api/payments/session` `{ref, token}` | Order owner or link holder | Returns Stripe's page address. 20 a minute |
| `POST /api/payments/webhook` | Stripe signature | Raw body |
| `POST /api/payments/refund` `{refund_id}` | `refunds.manage` | Sends a recorded refund once. 30 a minute |
| `GET /api/assistant` | Public | Whether it is available |
| `POST /api/assistant` `{message}` | Public | Answer and up to 3 products. 10 a minute |

Codes: `INVALID_REQUEST` `INVALID_SIGNATURE` `SIGN_IN_REQUIRED` `FORBIDDEN` `NOT_FOUND` `RATE_LIMITED` `PAYMENTS_DISABLED` `ASSISTANT_UNAVAILABLE` `SERVER_ERROR`.
