import React from "react";
import { motion, AnimatePresence } from "framer-motion";

export default function SuggestionsPanel({ suggestions, applySuggestion }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <AnimatePresence>
        {suggestions.map((s) => (
          <motion.div key={s.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="p-3 rounded-lg bg-slate-700 flex justify-between items-start">
            <div>
              <div className="font-semibold">{s.title}</div>
              <div className="text-xs text-slate-400">Impact ~ {Math.round(s.impact.kgCO2)} kg CO₂ • save ~ ₹{s.impact.money}</div>
            </div>
            <button className="text-xs bg-emerald-600 px-2 py-1 rounded text-white" onClick={() => applySuggestion(s)}>Apply</button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
