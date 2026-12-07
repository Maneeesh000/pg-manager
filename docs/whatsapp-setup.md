# Automatic WhatsApp: Meta setup (on your phone)

This is a one-time setup, and it takes about an hour across a day or two (Meta has to approve your display name and the two message templates). After it's done, PG Manager sends rent reminders and receipts on its own.

**Before you start**
- Use your phone's browser (Chrome). If a Meta page looks cramped, tap ⋮ → **Desktop site**.
- You need a **new SIM / phone number that is not on WhatsApp** (or one where you first delete the WhatsApp account in WhatsApp → Settings → Account → Delete account). Tenants will see messages from this number. It can be a cheap prepaid SIM, and it only needs to receive one SMS code.
- A debit or credit card for Meta's charges (about ₹0.13 a message, so roughly ₹45–60 a month for 160 tenants).

---

## 1. Make a Meta business account
1. Open **business.facebook.com** and log in with your Facebook account.
2. If it asks, create a business: business name = your PG's name, your name, your email.

## 2. Make a WhatsApp app
1. Open **developers.facebook.com** → **Get started** (register as a developer if asked; it's free).
2. Tap **My Apps** → **Create app**.
3. App name: `PG Manager`. Use case: **Connect with customers through WhatsApp**. Pick the business from step 1. Finish.
4. On the app page, open **WhatsApp → API Setup**. Meta gives you a free test number here; you can ignore it.

## 3. Add your PG's WhatsApp number
1. On **WhatsApp → API Setup**, scroll down and tap **Add phone number**.
2. Display name: your PG's name exactly as on your board, e.g. `Sri Sai PG`. Category: **Hotel & lodging** (or "Other").
3. Type the new number, choose **SMS**, enter the code.
4. Back on API Setup, choose this number in the **From** list. Copy the **Phone number ID** (a long number, *not* the phone number itself). You'll paste it in the app.

## 4. Add a payment card
1. Open **business.facebook.com/wa/manage** (WhatsApp Manager) → **Overview** or **Payment settings** (⚙ menu).
2. **Add payment method**, add your card, and fill in the business address.

## 5. Create the two message templates
In WhatsApp Manager → **Message templates** → **Create template**:

**Template 1**
- Category: **Utility**
- Name: `rent_reminder`
- Language: **English**
- Body (copy exactly):

```
Hi {{1}}, this is a rent reminder from {{2}}. Your rent of ₹{{3}} for room {{4}} is due on {{5}}. Payment details: {{6}}. Please ignore this message if you have already paid.
```
- Sample values Meta asks for: `Ravi`, `Sri Sai PG`, `5,000`, `101`, `05 Jan 2027`, `UPI ID sripg@ybl`
- Submit.

**Template 2**
- Category: **Utility**
- Name: `rent_receipt`
- Language: **English**
- Body (copy exactly):

```
Hi {{1}}, {{2}} has received your rent payment of ₹{{3}} for room {{4}} on {{5}}. Rent period: {{6}}. Balance due: ₹{{7}}. Thank you!
```
- Samples: `Ravi`, `Sri Sai PG`, `5,000`, `101`, `05 Jan 2027`, `05 Jan 2027 to 04 Feb 2027`, `0`
- Submit.

Approval usually takes minutes to a few hours. Wait until both show **Active**.

## 6. Get the permanent access token
(The token on the API Setup page stops working after a day, so don't use that one.)
1. Open **business.facebook.com/settings** → **Users → System users** → **Add**. Name `pgmanager`, role **Admin**.
2. Tap the new system user → **Assign assets**:
   - **Apps** → `PG Manager` → turn on **Full control**.
   - **WhatsApp accounts** → your account → turn on **Full control**.
3. Tap **Generate token** → choose app `PG Manager` → expiry **Never** → tick **whatsapp_business_messaging** and **whatsapp_business_management** → **Generate**.
4. **Copy the token** (long text starting with `EAA…`). Don't send it to anyone or paste it in a chat. You'll paste it only inside PG Manager.

## 7. Switch it on in PG Manager
Use the **admin phone** (the first phone that started sharing).
1. Settings → **PG details**: check the PG name and UPI ID are filled in (they go into the messages).
2. Settings → **Automatic WhatsApp**:
   - Paste the **Phone number ID** and the **Access token**.
   - Leave template names as `rent_reminder` / `rent_receipt` and language `en`.
   - Tap **Save**.
3. Type your own mobile number under **Send a test** → **Test reminder**, then **Test receipt**. Both should arrive on your WhatsApp from the PG number.
4. Tick **Switch on automatic messages** → **Save**.

That's it. From then on:
- Each tenant gets a reminder on their due date at 9 AM (and once more 3 days later if still unpaid; you can change both).
- When you or your father mark rent paid (full or part), the tenant gets the receipt within seconds.
- Everything sent shows under **Recent messages**. A ⚠️ line there explains any problem.
- The 💬 Remind and 🧾 Receipt buttons still work as before, through your own WhatsApp.

**Good to know**
- Business verification is not needed to start. Unverified businesses can message up to 250 people a day, which covers 160 tenants. Meta may ask for verification later (business documents) to raise that limit.
- If a tenant replies to the PG number, PG Manager doesn't show it, and a number used this way can't also be opened in the normal WhatsApp app. The reminder text already tells them how to pay, so replies should be rare.
- To stop everything, untick **Switch on automatic messages** and Save.
