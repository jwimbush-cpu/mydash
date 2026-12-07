# Setting up sign-ins and optional keys

Everything below is entered in the app's **Settings** on each device. It is saved in that
browser only and never sent to this repository. Sign-in happens directly between your
browser and Google or Microsoft; the app only gets a read-only token that stays on the device.

## Google Calendar and Google Tasks (about 10 minutes)

1. Open <https://console.cloud.google.com/> and create a project (any name, e.g. "MyDash").
2. Go to **APIs & Services → Library** and enable **Google Calendar API** and **Google Tasks API**.
3. Go to **APIs & Services → OAuth consent screen** (Google Auth Platform):
   - User type **External**, app name "MyDash", your email as support and developer contact.
   - Leave it in **Testing** and add your own Google account under **Test users**.
4. Go to **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type **Web application**.
   - Authorized JavaScript origins: `https://jwimbush-cpu.github.io`
   - No redirect URI is needed.
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) into
   MyDash **Settings → Calendar sign-in → Google OAuth client ID**, then tap **Connect Google**
   on the 📅 Today page.

Google shows an "app isn't verified" screen because the app is in testing mode. That is
expected for a personal app; choose **Continue**. Testing-mode sign-ins last about a week,
after which you tap Connect Google again.

## Outlook / Microsoft 365 calendar and To Do (about 10 minutes)

1. Open <https://entra.microsoft.com/> (or Azure portal) → **App registrations → New registration**.
   - Name "MyDash".
   - Supported account types: **Accounts in any organizational directory and personal
     Microsoft accounts**.
   - Redirect URI: platform **Single-page application (SPA)**, URI
     `https://jwimbush-cpu.github.io/mydash/`
2. After it is created, open **API permissions → Add a permission → Microsoft Graph →
   Delegated** and add **Calendars.Read** and **Tasks.Read** (User.Read is already there).
3. Copy the **Application (client) ID** from the Overview page into
   MyDash **Settings → Calendar sign-in → Microsoft application (client) ID**, then tap **Connect Outlook**.

A work account may need your company's admin to allow the app. A personal Outlook.com
account works without that.

## Optional keys

- **Gas prices (EIA):** register free at <https://www.eia.gov/opendata/register.php>, then paste
  the key into **Settings → EIA API key**. Without it the Gas page shows GasBuddy links only.
- **Live watchlist prices (Finnhub):** sign up free at <https://finnhub.io/register> and paste the
  key into **Settings → Finnhub API key**. Without it, prices update every 30 minutes.

## Signing out

Tap **Sign out** on the 📅 Today page to delete the tokens from that device. You can also
remove access any time at <https://myaccount.google.com/permissions> or
<https://account.microsoft.com/privacy/app-access>.
