# TourDesk

TourDesk is a FastAPI prototype for travel agents, tour guides, and clients. It supports login, group joining with a unique tour ID, role-based dashboards, client records, travel documents, group messages, itinerary items, and support tickets.

## Run locally

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --reload
```

Then open:

```text
http://127.0.0.1:8000
```

## Testing notes

Email and phone login use a simulated local OTP in this prototype. The app shows the OTP on the login screen after you click **Send OTP**, so testing does not require paid SMS or email services.

There is no preset group ID. Log in as a guide first, enter any group ID you want, and the app will create that group. Clients can then log in separately and join using the same group ID.
