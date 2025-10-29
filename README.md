TicketBoss – Event Ticketing API
================================

Overview
--------
TicketBoss is a tiny event-ticketing JSON API that supports real-time seat reservations with optimistic concurrency control. It prevents over-selling and returns immediate accept/deny responses.

Getting Started
---------------
Prerequisites:
- Node.js 20+
- MySQL 8+

Environment variables (create a `.env` file):
```
DB_HOST=localhost
DB_USER=root
DB_PASS=yourpassword
DB_NAME=ticketboss
PORT=3000
```

Do not commit your real `.env`. A sample is shown above.

Install and run:
```
npm install
npm run start
```

On first startup the app ensures database schema exists and seeds the default event:
```
{
  "eventId": "node-meetup-2025",
  "name": "Node.js Meet-up",
  "totalSeats": 500,
  "availableSeats": 500,
  "version": 0
}
```

API
---
- POST `/reservations/` — Reserve seats
  - Request:
    ```json
    { "partnerId": "abc-corp", "seats": 3 }
    ```
  - Responses:
    - 201 Created:
      ```json
      { "reservationId": "uuid", "seats": 3, "status": "confirmed" }
      ```
    - 400 Bad Request if seats ≤ 0 or > 10
    - 409 Conflict `{ "error": "Not enough seats left" }`

- DELETE `/reservations/:reservationId` — Cancel reservation
  - Responses:
    - 204 No Content on success (seats returned)
    - 404 Not Found if unknown or already cancelled

- GET `/reservations/` — Event summary
  - Response 200 OK:
    ```json
    {
      "eventId": "node-meetup-2025",
      "name": "Node.js Meet-up",
      "totalSeats": 500,
      "availableSeats": 42,
      "reservationCount": 458,
      "version": 14
    }
    ```

Technical Decisions
-------------------
- Storage: MySQL with InnoDB, schema ensured at startup.
- Concurrency: Version column on `events` implements optimistic concurrency. We additionally use short-lived transactions. A failed version match yields 409.
- Limits: Max 10 seats per reservation enforced in the API.

Development
-----------
Run with autoreload:
```
npm run dev
```
