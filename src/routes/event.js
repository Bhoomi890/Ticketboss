import express from "express";
import { pool } from "../db.js";


const router = express.Router();

// GET /events/:id/summary — show event details
router.get("/:id/summary", async (req, res) => {
  const eventId = req.params.id;

  try {
    // Step 1: Fetch event details
    const [rows] = await pool.query(
      "SELECT event_id, name, total_seats, available_seats, version FROM events WHERE event_id = ?",
      [eventId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: "Event not found" });
    }

    const event = rows[0];

    // Step 2: Count total confirmed reservations
    const [countRows] = await pool.query(
      "SELECT COUNT(*) AS reservationCount FROM reservations WHERE event_id = ? AND status = 'confirmed'",
      [eventId]
    );

    event.reservationCount = countRows[0].reservationCount;

    // Step 3: Return result
    res.json(event);
  } catch (err) {
    console.error("Error fetching event summary:", err);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
