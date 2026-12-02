import { motion } from "framer-motion";
import { useAuth } from "../auth/AuthProvider";
import StatusBar from "../components/StatusBar";

/** Temporary: replaced by the real home screen in the next step. */
export default function HomePlaceholder() {
  const { lock } = useAuth();
  return (
    <motion.main
      className="layer"
      initial={{ opacity: 0, scale: 0.92, filter: "blur(10px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      style={{ display: "grid", placeItems: "center", textAlign: "center" }}
    >
      <StatusBar />
      <div>
        <p style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>Unlocked</p>
        <p style={{ opacity: 0.7, margin: "6px 0 22px" }}>The home screen comes next.</p>
        <button
          onClick={() => void lock()}
          style={{ padding: "12px 26px", borderRadius: 999, background: "rgba(255,255,255,.16)", fontWeight: 600 }}
        >
          Lock
        </button>
      </div>
    </motion.main>
  );
}
