import "../styles/wallpaper.css";

export default function Wallpaper() {
  return (
    <div className="wallpaper" aria-hidden="true">
      <div className="wp-blob wp-navy" />
      <div className="wp-blob wp-steel" />
      <div className="wp-blob wp-glow" />
      <div className="wp-blob wp-dark" />
      <div className="wp-vignette" />
    </div>
  );
}
