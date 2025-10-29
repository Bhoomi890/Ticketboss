// app.js
require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const mysql = require('mysql2/promise');
const { v4: uuidv4 } = require('uuid');

const app = express();
app.use(bodyParser.json());

const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database: process.env.DB_NAME || 'ticketboss',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
};

let pool;
(async function initPool(){
  pool = mysql.createPool(DB_CONFIG);
})();

// Helper: get event
async function getEvent(connection, eventId) {
  const [rows] = await connection.execute('SELECT * FROM events WHERE eventId = ?', [eventId]);
  return rows[0];
}

/**
 * POST /reservations/
 * body: { partnerId, seats }
 */
app.post('/reservations', async (req, res) => {
  const { partnerId, seats } = req.body;
  const eventId = 'node-meetup-2025';

  // Validation
  if (!partnerId || typeof partnerId !== 'string') {
    return res.status(400).json({ error: 'partnerId required' });
  }
  const seatsNum = Number(seats);
  if (!Number.isInteger(seatsNum) || seatsNum <= 0 || seatsNum > 10) {
    return res.status(400).json({ error: 'seats must be integer between 1 and 10' });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Read current version & availableSeats
    const [evRows] = await connection.execute(
      'SELECT availableSeats, version FROM events WHERE eventId = ? FOR UPDATE',
      [eventId]
    );
    const ev = evRows[0];
    if (!ev) {
      await connection.rollback();
      return res.status(500).json({ error: 'event not found' });
    }

    if (ev.availableSeats < seatsNum) {
      await connection.rollback();
      return res.status(409).json({ error: 'Not enough seats left' });
    }

    // Try optimistic update by checking version (we already locked row with FOR UPDATE, but still bump version)
    const newVersion = ev.version + 1;
    const [updateResult] = await connection.execute(
      'UPDATE events SET availableSeats = availableSeats - ?, version = ? WHERE eventId = ? AND version = ?',
      [seatsNum, newVersion, eventId, ev.version]
    );

    if (updateResult.affectedRows !== 1) {
      // Somebody else updated the event between our read and update
      await connection.rollback();
      return res.status(409).json({ error: 'Not enough seats left or concurrent update' });
    }

    // Insert reservation
    const reservationId = uuidv4();
    await connection.execute(
      'INSERT INTO reservations (reservationId, eventId, partnerId, seats, status) VALUES (?, ?, ?, ?, ?)',
      [reservationId, eventId, partnerId, seatsNum, 'confirmed']
    );

    await connection.commit();

    return res.status(201).json({
      reservationId,
      seats: seatsNum,
      status: 'confirmed'
    });
  } catch (err) {
    await connection.rollback();
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    connection.release();
  }
});

/**
 * DELETE /reservations/:reservationId
 * Cancel reservation and restore seats
 */
app.delete('/reservations/:reservationId', async (req, res) => {
  const { reservationId } = req.params;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Find reservation
    const [rows] = await connection.execute(
      'SELECT reservationId, eventId, seats, status FROM reservations WHERE reservationId = ? FOR UPDATE',
      [reservationId]
    );
    const r = rows[0];
    if (!r || r.status === 'cancelled') {
      await connection.rollback();
      return res.status(404).json({ error: 'reservation not found or already cancelled' });
    }

    // Read event version (lock)
    const [evRows] = await connection.execute(
      'SELECT availableSeats, version FROM events WHERE eventId = ? FOR UPDATE',
      [r.eventId]
    );
    const ev = evRows[0];
    if (!ev) {
      await connection.rollback();
      return res.status(500).json({ error: 'event not found' });
    }

    const newVersion = ev.version + 1;

    // Update event: add seats back
    const [updateResult] = await connection.execute(
      'UPDATE events SET availableSeats = availableSeats + ?, version = ? WHERE eventId = ? AND version = ?',
      [r.seats, newVersion, r.eventId, ev.version]
    );

    if (updateResult.affectedRows !== 1) {
      await connection.rollback();
      return res.status(409).json({ error: 'Concurrent update, try again' });
    }

    // Mark reservation cancelled (do not delete to keep audit; we can also delete if you prefer)
    await connection.execute(
      'UPDATE reservations SET status = ? WHERE reservationId = ?',
      ['cancelled', reservationId]
    );

    await connection.commit();
    return res.status(204).send();
  } catch (err) {
    await connection.rollback();
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  } finally {
    connection.release();
  }
});

/**
 * GET /reservations/
 * Optional: ?status=confirmed|cancelled
 */
app.get('/reservations', async (req, res) => {
  const status = req.query.status;
  let q = 'SELECT reservationId, eventId, partnerId, seats, status, createdAt FROM reservations';
  const params = [];
  if (status) {
    q += ' WHERE status = ?';
    params.push(status);
  }
  q += ' ORDER BY createdAt DESC LIMIT 1000';
  try {
    const [rows] = await pool.execute(q, params);
    return res.status(200).json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'internal server error' });
  }
});

/**
 * GET /event
 * Return event summary
 */
app.get('/event', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT e.eventId, e.name, e.totalSeats, e.availableSeats, 
              (SELECT COUNT(*) FROM reservations r WHERE r.eventId = e.eventId AND r.status = 'confirmed') AS reservationCount,
              e.version
       FROM events e WHERE eventId = ?`,
      ['node-meetup-2025']
    );
    if (!rows[0]) return res.status(404).json({ error: 'event not found' });
    return res.status(200).json(rows[0]);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'internal server error' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`TicketBoss listening on ${PORT}`));
