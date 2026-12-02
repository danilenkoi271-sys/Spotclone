import { AnimatePresence, MotionConfig } from "framer-motion";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import Wallpaper from "./components/Wallpaper";
import HomePlaceholder from "./screens/HomePlaceholder";
import LockScreen from "./screens/LockScreen";

function Stage() {
  const { status } = useAuth();
  return (
    <>
      <Wallpaper />
      <div className="screen">
        <AnimatePresence>
          {(status === "locked" || status === "unconfigured") && (
            <LockScreen key="lock" unconfigured={status === "unconfigured"} />
          )}
        </AnimatePresence>
        {status === "unlocked" && <HomePlaceholder key="home" />}
      </div>
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <Stage />
      </AuthProvider>
    </MotionConfig>
  );
}
