"use client";

import { useEffect, useState } from "react";
import { Dish } from "./Dish";

// The landing page's plate runs a training on a loop: 64 chunks read, the
// units linked, the plate stained, then a fresh plate.
const TOTAL = 64;
const STAGES = ["extracting", "assembling", "embedding", "done"] as const;

export function DemoDish() {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setT(TOTAL + 30);
      return;
    }
    const id = setInterval(() => setT((x) => (x > TOTAL + 40 ? 0 : x + 1)), 140);
    return () => clearInterval(id);
  }, []);
  const done = Math.min(TOTAL, t);
  const stage = t < TOTAL ? STAGES[0] : t < TOTAL + 8 ? STAGES[1] : t < TOTAL + 16 ? STAGES[2] : STAGES[3];
  return (
    <Dish
      total={TOTAL}
      done={done}
      stage={stage}
      seed="landing"
      caption={
        <span className="label">
          {stage === "done" ? "64 chunks read · linked · stained" : stage === "extracting" ? `reading chunk ${done} / ${TOTAL}` : `${stage}…`}
        </span>
      }
    />
  );
}
