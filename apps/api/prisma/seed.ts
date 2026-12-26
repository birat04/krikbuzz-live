import { disconnectDatabase } from "../src/config/db.js";
import { seedDatabase } from "../src/db/seed.js";

seedDatabase()
  .then(async () => {
    console.log("Database seeded successfully.");
    await disconnectDatabase();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("Failed to seed database:", err);
    await disconnectDatabase();
    process.exit(1);
  });
