# Facebook Page auto-reply setup

RAZA's callback is:

`https://raza-ai-business-manager.vercel.app/api/facebook-webhook`

Set the Meta Webhooks product to object `Page`, use the callback above, and use the verification token supplied to the Page owner. Enable included event values and subscribe to `feed` and `messages`.

The owner must grant the Facebook Login for Business configuration:
- `pages_show_list`
- `pages_manage_metadata`
- `pages_messaging`
- `pages_manage_engagement`
- `pages_read_engagement`
- `business_management`

After the Webhooks callback is verified, RAZA's Start automatic replies control installs the app on the connected Page using `/{page-id}/subscribed_apps`.

Messenger responses are limited to Meta's standard 24-hour messaging window. Public comment replies use the Page comment-replies edge. Phone numbers and email addresses are redacted before inbound text is sent for AI drafting. The system flags order, price, availability, refund, complaint, and health questions for human follow-up.
