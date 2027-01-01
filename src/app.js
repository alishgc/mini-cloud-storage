
const express = require("express");
const cors = require("cors");

const path = require("path");

const app = express();
// Serve frontend
app.use(express.static(path.join(__dirname, "../public")));

const healthRoutes = require("./routes/health.routes");
const fileRoutes = require("./routes/file.routes");
const authRoutes = require("./routes/auth.routes");
const errorHandler = require("./middleware/error.middleware");


app.use(cors({
    origin: [
        "http://localhost:5500",
        "http://127.0.0.1:5500"
    ]
}));

app.use(express.json());

app.use("/api/health", healthRoutes);
app.use("/api/files", fileRoutes);
app.use("/api/auth", authRoutes);

app.use(errorHandler);

module.exports = app;
