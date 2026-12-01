import "./hero-mascot.css";

/** Where the mascot goes when it is clicked. */
const MASCOT_HREF = "https://claudie.pinui.xyz/";

/**
 * Claudie, the little block who hops along the foot of the hero — Figma 678:98.
 *
 * It rests, glances the way it is about to go, hop-walks across the frame,
 * blinks, looks back and hops home: one 16s loop, every limb on the same
 * clock. It is all CSS keyframes (hero-mascot.css), so like the rest of the
 * hero it is moving at first paint, before any JavaScript has run, and it
 * costs the main thread nothing: every keyframe is a transform.
 *
 * A moving thing is hard to click, so hovering it stops it where it stands
 * and it says hello; on a phone a tap simply follows the link. With reduced
 * motion it stands still in the middle.
 *
 * Drawn on the Figma frame's own 128-unit grid, so each part sits exactly
 * where the design puts it and scales as one with the hero's `em`.
 */
export default function HeroMascot() {
  return (
    <div className="pmascot">
      <div className="pmascot__track">
        <a
          className="pmascot__link"
          href={MASCOT_HREF}
          target="_blank"
          rel="noopener"
          aria-label="Meet Claudie (opens in a new tab)"
        >
          <span className="pmascot__bubble" aria-hidden="true">
            Hi, I&rsquo;m Claudie
          </span>
          <span className="pmascot__shadow" aria-hidden="true" />
          <span className="pmascot__lean" aria-hidden="true">
            <svg className="pmascot__body" viewBox="0 0 128 128" fill="none" focusable="false">
              {/* arms: rounded tips out, inner ends tucked under the body */}
              <g className="pmascot__arm pmascot__arm--l">
                <rect x="15.77" y="60.17" width="10" height="20" rx="2" className="pmascot__limb" fill="#fff" transform="rotate(49 20.77 70.17)" />
              </g>
              <g className="pmascot__arm pmascot__arm--r">
                <rect x="101.83" y="60.17" width="10" height="20" rx="2" className="pmascot__limb" fill="#fff" transform="rotate(-49 106.83 70.17)" />
              </g>
              <g className="pmascot__legs">
                <rect x="46" y="80" width="10" height="23" rx="5" className="pmascot__limb" fill="#fff" />
                <rect x="72" y="80" width="10" height="23" rx="5" className="pmascot__limb" fill="#fff" />
              </g>
              <rect x="25" y="39" width="78" height="50" rx="7" fill="#d87656" stroke="#c8603c" strokeWidth="2" />
              {/* the soft inner light along the top-left edge */}
              <path
                d="M28 87V46a5 5 0 0 1 5-5h66"
                stroke="#fff"
                strokeOpacity="0.28"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <g className="pmascot__eyes">
                <rect x="48" y="57" width="10" height="14" rx="2" fill="#fff" />
                <rect x="70" y="57" width="10" height="14" rx="2" fill="#fff" />
              </g>
            </svg>
          </span>
        </a>
      </div>
    </div>
  );
}
