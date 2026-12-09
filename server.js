import express from "express";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import helmet from "helmet";
import { connectDatabase, closeDatabase } from "./config/database.js";
import Dream from "./models/Dream.js";
import mongoose from "mongoose";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();

/*
Challenge:
  1. Push this code to GitHub.
  hint.md for git command help.
*/

if (process.env.NODE_ENV === "production") {
    app.use(helmet());
}

const PORT = process.env.PORT || 3001;

// Middleware
app.use(express.json());
app.use(express.static(join(__dirname, "public")));

let server;
process.on("SIGTERM", gracefulShutdown);

// Establish the connection and indexes before accepting requests.
try {
    if (!process.env.MONGODB_URI?.trim()) {
        throw new Error("Server misconfigured: MONGODB_URI is missing");
    }
    if (!process.env.OPENAI_API_KEY?.trim()) {
        throw new Error("Server misconfigured: OPENAI_API_KEY is missing");
    }
    await connectDatabase();
    try {
        await Dream.init();
    } catch {
        throw new Error(
            "Unable to initialize MongoDB indexes. Check permissions and existing records.",
        );
    }
    const { default: dreamsRouter } = await import("./routes/dreams.js");
    app.use("/api/dreams", dreamsRouter);
    server = app.listen(PORT, "0.0.0.0", () => {
        console.log(`Server running on port ${server.address().port}`);
    });
    server.on("error", () => {
        console.error("Unable to start HTTP server. Check PORT availability.");
        process.exit(1);
    });
    // const shutdown = () => {
    //     const timeout = setTimeout(() => process.exit(1), 10000);
    //     timeout.unref();
    //     server.close(async () => {
    //         try {
    //             await closeDatabase();
    //             clearTimeout(timeout);
    //         } catch {
    //             process.exitCode = 1;
    //         }
    //     });
    // };
    // process.once("SIGTERM", shutdown);
    // process.once("SIGINT", shutdown);
} catch (error) {
    console.error(error.message);
    await closeDatabase();
    process.exitCode = 1;
}

// last time I'm tired
app.get("/health", async (request, response) => {
    try {
        await mongoose.connection.db.admin().ping();
        response.json({
            status: "ok",
            db: "connected",
            uptime: process.uptime(),
        });
    } catch (error) {
        response.status(503).json({
            status: "error",
            db: "disconnected",
            uptime: process.uptime(),
            errorMsg: error.message,
        });
    }
});

// shutdown endpoint: delete after testing
app.get("/shutdown", (req, res) => {
    console.log("=== MANUAL SHUTDOWN TRIGGERED ===");
    res.send("Shutting down...");

    setTimeout(() => {
        process.kill(process.pid, "SIGTERM");
    }, 100);
});

async function gracefulShutdown() {
    console.log("SIGTERM received, shutting down gracefully");
    // Close the server first (stop accepting new connections)
    server.close(() => {
        console.log("HTTP server closed");
    });
    // Then close database pool
    try {
        await closeDatabase();
        console.log("Database is closed");
        process.exit(0);
    } catch (error) {
        console.error(`Error closing database:", ${error.message}`);
        process.exit(1);
    }
}
