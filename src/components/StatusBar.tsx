import { formatClock, useNow } from "../lib/useNow";
import "../styles/statusbar.css";

/** iOS-style status bar. Icons are simple hand-drawn SVGs. */
export default function StatusBar({ showTime = true }: { showTime?: boolean }) {
  const now = useNow(1000);
  return (
    <div className="statusbar" aria-hidden="true">
      <span className="sb-time">{showTime ? formatClock(now) : ""}</span>
      <span className="sb-icons">
        <svg width="18" height="12" viewBox="0 0 18 12" fill="#fff">
          <rect x="0" y="8" width="3" height="4" rx="1" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="1" opacity=".95" />
          <rect x="10" y="3" width="3" height="9" rx="1" opacity=".4" />
          <rect x="15" y="0" width="3" height="12" rx="1" opacity=".4" />
        </svg>
        <svg width="17" height="12" viewBox="0 0 17 12" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round">
          <path d="M1.4 4.2a10 10 0 0 1 14.2 0" />
          <path d="M3.9 6.9a6.4 6.4 0 0 1 9.2 0" />
          <circle cx="8.5" cy="10" r="1.1" fill="#fff" stroke="none" />
        </svg>
        <svg width="27" height="13" viewBox="0 0 27 13" fill="none">
          <rect x=".5" y=".5" width="22" height="12" rx="3.6" stroke="#fff" strokeOpacity=".45" />
          <rect x="2" y="2" width="19" height="9" rx="2.2" fill="#fff" />
          <path d="M24.2 4.4v4.2c.9-.35 1.5-1.2 1.5-2.1s-.6-1.75-1.5-2.1Z" fill="#fff" fillOpacity=".5" />
        </svg>
      </span>
    </div>
  );
}
