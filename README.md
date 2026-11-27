# FairSeat

FairSeat is a phone-first event ticketing frontend demo using React, Vite and versioned localStorage data.

## Run

```powershell
npm install
npm run dev -- --host
```

Open `http://127.0.0.1:5173`.

## Test and build

```powershell
npm test
npm run lint
npm run build
```

## Demo accounts

- Customer: `demo@fairseat.test` / `Demo@1234`
- Second customer: `demo2@fairseat.test` / `Demo@1234`
- Organiser: `organiser@fairseat.test` / `Org@12345`

Demo passwords are hashed with bcrypt before being stored locally.

## Phone testing

Keep the PC and phone on the same network, run `npm run dev -- --host`, and open the Network URL printed by Vite. Camera scanning requires localhost or HTTPS.
