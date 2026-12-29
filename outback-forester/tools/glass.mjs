import { CARS } from "../src/cars.js"; import { writeFileSync } from "fs";
writeFileSync(process.argv[2], JSON.stringify(Object.fromEntries(Object.entries(CARS).map(([k, c]) => [k, Object.fromEntries(["side", "front", "rear"].map((v) => [v, c[v].filter(([m]) => m === "glass").map(([, p]) => p)]))]))));
