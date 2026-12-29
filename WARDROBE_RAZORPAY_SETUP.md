# Kinetic Wardrobe — Razorpay setup

The Razorpay integration is deployed as the Supabase Edge Function `wardrobe-razorpay`. It requires two **server-side** Supabase Function secrets:

- `RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`\n- `RAZORPAY_WEBHOOK_SECRET`

## Configure test mode

1. Sign in to the Razorpay Dashboard and switch to **Test Mode**.
2. Generate or copy the Test Mode API Key ID and Key Secret.
3. Open the KINETIC CREW Supabase project.
4. Open **Project Settings → Edge Functions → Secrets** (or the project's Edge Function secrets page).
5. Add the two secrets above. Do not put the Key Secret in frontend code, GitHub, Vercel client environment variables, or chat.
6. Test with a priced Wardrobe item and a Razorpay test payment method.

For production, complete Razorpay account activation/KYC, switch to Live Mode, and replace both secrets with the Live API Key ID and Key Secret.

## How Wardrobe payment works

- Admins set a product price in rupees in the Wardrobe product card or when publishing a new item. The database stores paise.
- A member submits an order request. The existing inventory reservation and admin approval workflow remains.
- After the admin confirms the order, the member sees **Pay securely with Razorpay** in My Orders.
- The Edge Function creates the Razorpay order using the server-side price snapshot, verifies the checkout HMAC signature, and fetches the payment from Razorpay to confirm the exact amount, currency, and captured status. A separately signed webhook endpoint reconciles captured, failed, and refunded payments if the browser closes before the checkout callback completes.
- Only after verification does the order advance to `payment_confirmed`. Admin processing, delivery OTP, tracking, and returns remain in the existing workflow.
- Products without a price remain request-only and retain the existing offline/manual confirmation path.

## Important

Never expose `RAZORPAY_KEY_SECRET` or Supabase `service_role` credentials to the browser. A frontend success callback is not proof of payment; the server-side signature and Razorpay API verification are required. The Edge Function is deployed with JWT verification enabled.
