import express from "express";
import dotenv from "dotenv";
import { testConnection } from "./db.js";
import reservationRoutes from "./routes/reservations.js"; 
import eventRoutes from "./routes/events.js";
 // 👈 this line is required
import { seedDatabase } from "./seed.js";

dotenv.config();
const app = express();
app.use(express.json());

app.get("/", (req, res) => {
  res.send("TicketBoss API running and connected to MySQL!");
});

// 👇 this line connects your routes
app.use("/reservations", reservationRoutes);
app.use("/events", eventRoutes);

testConnection();
// Ensure schema exists and default event is seeded
seedDatabase().then(() => {
  console.log("✅ Database schema ensured and default event seeded (if missing)");
}).catch((err) => {
  console.error("❌ Seeding error:", err.message);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
