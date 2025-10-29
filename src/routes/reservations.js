import express from "express";
import { pool } from "../db.js";
import { v4 as uuidv4 } from "uuid";

const router = express.Router();
const EVENT_ID = "node-meetup-2025";

// Create a new reservation
router.post("/", async (req, res) => {
  const { partnerId, seats } = req.body;

  if (!partnerId || !Number.isInteger(seats) || seats <= 0 || seats > 10) {
    return res.status(400).json({ error: "Invalid input. Seats must be between 1 and 10." });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Fetch event details
    const [rows] = await connection.query(
      "SELECT available_seats, version FROM events WHERE event_id = ? FOR UPDATE",
      [EVENT_ID]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: "Event not found" });
    }

    const { available_seats, version } = rows[0];

    if (available_seats < seats) {
      await connection.rollback();
      return res.status(409).json({ error: "Not enough seats left" });
    }

    // Optimistic concurrency control
    const [updateResult] = await connection.query(
      `UPDATE events
       SET available_seats = available_seats - ?, version = version + 1
       WHERE event_id = ? AND version = ?`,
      [seats, EVENT_ID, version]
    );

    if (updateResult.affectedRows === 0) {
      await connection.rollback();
      return res.status(409).json({ error: "Concurrent update, try again" });
    }

    // Insert reservation
    const reservationId = uuidv4();
    await connection.query(
      `INSERT INTO reservations (reservation_id, event_id, partner_id, seats, status)
       VALUES (?, ?, ?, ?, 'confirmed')`,
      [reservationId, EVENT_ID, partnerId, seats]
    );

    await connection.commit();
    return res.status(201).json({ reservationId, seats, status: "confirmed" });

  } catch (err) {
    console.error("Error:", err);
    await connection.rollback();
    return res.status(500).json({ error: "Internal Server Error" });
  } finally {
    connection.release();
  }
});
// DELETE /reservations/:id — cancel a reservation
router.delete("/:id", async (req, res) => {
  const id = req.params.id;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Step 1: Find reservation
    const [rows] = await connection.query(
      "SELECT * FROM reservations WHERE reservation_id = ? FOR UPDATE",
      [id]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: "Reservation not found" });
    }

    const reservation = rows[0];

    // Step 2: Prevent double cancel
    if (reservation.status === "cancelled") {
      await connection.rollback();
      return res.status(404).json({ error: "Reservation not found" });
    }

    // Step 3: Get event details (version for optimistic locking)
    const [eventRows] = await connection.query(
      "SELECT available_seats, version FROM events WHERE event_id = ? FOR UPDATE",
      [reservation.event_id]
    );

    if (eventRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ error: "Event not found" });
    }

    const { version } = eventRows[0];

    // Step 4: Restore seats to event
    const [updateResult] = await connection.query(
      `UPDATE events
       SET available_seats = available_seats + ?, version = version + 1
       WHERE event_id = ? AND version = ?`,
      [reservation.seats, reservation.event_id, version]
    );

    if (updateResult.affectedRows === 0) {
      await connection.rollback();
      return res.status(409).json({ error: "Concurrent update, try again" });
    }

    // Step 5: Update reservation status
    await connection.query(
      "UPDATE reservations SET status = 'cancelled' WHERE reservation_id = ?",
      [id]
    );

    await connection.commit();
    return res.status(204).send();

  } catch (err) {
    console.error("Error:", err);
    await connection.rollback();
    return res.status(500).json({ error: "Internal server error" });
  } finally {
    connection.release();
  }
});

// GET /reservations/ — event summary (single event)
router.get("/", async (req, res) => {
  const EVENT_ID = "node-meetup-2025";
  try {
    const [rows] = await pool.query(
      "SELECT event_id, name, total_seats, available_seats, version FROM events WHERE event_id = ?",
      [EVENT_ID]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: "Event not found" });
    }

    const ev = rows[0];
    const [countRows] = await pool.query(
      "SELECT COUNT(*) AS reservationCount FROM reservations WHERE event_id = ? AND status = 'confirmed'",
      [EVENT_ID]
    );

    const response = {
      eventId: ev.event_id,
      name: ev.name,
      totalSeats: ev.total_seats,
      availableSeats: ev.available_seats,
      reservationCount: countRows[0].reservationCount,
      version: ev.version,
    };

    return res.status(200).json(response);
  } catch (err) {
    console.error("Error fetching event summary:", err);
    return res.status(500).json({ error: "Internal Server Error" });
  }
});


export default router;
