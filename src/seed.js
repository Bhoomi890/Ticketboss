import { pool } from "./db.js";

const DEFAULT_EVENT = {
  eventId: "node-meetup-2025",
  name: "Node.js Meet-up",
  totalSeats: 500,
  availableSeats: 500,
  version: 0,
};

export async function seedDatabase() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // Create tables if they do not exist
    await connection.query(`
      CREATE TABLE IF NOT EXISTS events (
        event_id VARCHAR(255) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        total_seats INT NOT NULL,
        available_seats INT NOT NULL,
        version INT NOT NULL
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS reservations (
        reservation_id VARCHAR(255) PRIMARY KEY,
        event_id VARCHAR(255) NOT NULL,
        partner_id VARCHAR(255) NOT NULL,
        seats INT NOT NULL,
        status VARCHAR(20) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_event_id (event_id),
        CONSTRAINT fk_res_event
          FOREIGN KEY (event_id)
          REFERENCES events(event_id)
          ON DELETE CASCADE
      ) ENGINE=InnoDB;
    `);

    // Seed default event if not exists
    const [rows] = await connection.query(
      "SELECT event_id FROM events WHERE event_id = ?",
      [DEFAULT_EVENT.eventId]
    );

    if (rows.length === 0) {
      await connection.query(
        `INSERT INTO events (event_id, name, total_seats, available_seats, version)
         VALUES (?, ?, ?, ?, ?)`,
        [
          DEFAULT_EVENT.eventId,
          DEFAULT_EVENT.name,
          DEFAULT_EVENT.totalSeats,
          DEFAULT_EVENT.availableSeats,
          DEFAULT_EVENT.version,
        ]
      );
      // No reservations to seed initially
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}


