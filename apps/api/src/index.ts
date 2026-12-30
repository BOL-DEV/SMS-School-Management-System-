import "dotenv/config";
import express from "express";
import { createApp } from "./create-app.js";

const app = createApp(express());

export default app;
