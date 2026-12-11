import { Check, CircleAlert, Clipboard, Users } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Badge,
  Button,
  Card,
  CodPlayerName,
  CountryFlag,
  Link,
  VisuallyHidden,
} from "../../components/ui";
import { getMapImageSources } from "../../lib/mapImages";
import { mapDetailPath, playerDetailPath, type SourceId } from "../../lib/routing";
import { pingQuality, type ServerPlayerViewModel, type ServerViewModel } from "./serverModel";
import "./serverCard.css";

const serverCountries: Readonly<Record<string, { code: string; name: string }>> = {
  au: { code: "AU", name: "Australia" },
  de: { code: "DE", name: "Germany" },
  fr: { code: "FR", name: "France" },
  gb: { code: "GB", name: "United Kingdom" },
  hk: { code: "HK", name: "Hong Kong" },
  hu: { code: "HU", name: "Hungary" },
  ro: { code: "RO", name: "Romania" },
  ru: { code: "RU", name: "Russia" },
  uae: { code: "AE", name: "United Arab Emirates" },
  uk: { code: "GB", name: "United Kingdom" },
  us: { code: "US", name: "United States" },
};

/** Long enough that sweeping the pointer down the Map column opens no preview. */
const PREVIEW_OPEN_DELAY_MS = 300;

/**
 * `card` is the full grid card. `tile` is the short one the grid uses for an
 * empty server: no roster, icon-only copy. `row` is a list view line, with the
 * same parts as the card laid out as table cells.
 */
export type ServerCardLayout = "card" | "tile" | "row";

export function ServerCard({
  server,
  source,
  layout = "card",
  showGame = false,
}: {
  server: ServerViewModel;
  source: SourceId;
  layout?: ServerCardLayout;
  /** Tag the card with its game, for a list that mixes COD2 and COD4. */
  showGame?: boolean;
}) {
  const tile = layout === "tile";
  const headingId = useId();
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [imageFailed, setImageFailed] = useState(false);
  const [preview, setPreview] = useState<"above" | "below" | null>(null);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const previewTimer = useRef<number | undefined>(undefined);
  const country = getServerCountry(server.domain);
  const imageSources =
    server.mapName === "Map unavailable" ? null : getMapImageSources(server.mapName);
  const statusLabel = server.online ? "Online" : "Offline";
  const [host, port] = server.connectionAddress?.split(":") ?? [];
  const copyLabel = server.connectionAddress
    ? copyState === "copied"
      ? `${server.connectionAddress} copied`
      : copyState === "failed"
        ? `Retry copying ${server.connectionAddress}`
        : `Copy ${server.connectionAddress}`
    : "Copy server address";
  const copyTitle =
    copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy address";

  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2_000);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  useEffect(() => () => window.clearTimeout(previewTimer.current), []);

  const copyAddress = async () => {
    if (!server.connectionAddress) return;

    try {
      await navigator.clipboard.writeText(server.connectionAddress);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  // A row's map name previews its screenshot after a short wait, for a mouse or
  // pen over it or keyboard focus on it; a touch or a click just follows the link.
  // The image is not in the document until then, so nothing is fetched early. It
  // opens on whichever side of the name has more of the viewport, measured as it
  // opens so that focus scrolling the row into view has settled: a row near the
  // bottom of the page is never cut off.
  const openPreview = (target: HTMLElement) => {
    window.clearTimeout(previewTimer.current);
    previewTimer.current = window.setTimeout(() => {
      const { top, bottom } = target.getBoundingClientRect();
      setPreview(top > window.innerHeight - bottom ? "above" : "below");
    }, PREVIEW_OPEN_DELAY_MS);
  };
  const closePreview = () => {
    window.clearTimeout(previewTimer.current);
    setPreview(null);
    setPreviewLoaded(false);
  };
  const previewHandlers =
    layout === "row"
      ? {
          onBlur: closePreview,
          onFocus: (event: FocusEvent<HTMLElement>) => {
            if (event.currentTarget.matches(":focus-visible")) openPreview(event.currentTarget);
          },
          onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
            if (event.key === "Escape") closePreview();
          },
          onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => {
            if (event.pointerType !== "touch") openPreview(event.currentTarget);
          },
          onPointerLeave: closePreview,
        }
      : undefined;

  const addressControl = server.connectionAddress ? (
    <Button
      className="server-card__address"
      aria-label={copyLabel}
      // The tile and a narrow row hide the address, so their tooltip names what gets copied.
      title={layout === "card" ? copyTitle : copyLabel}
      size="small"
      variant="ghost"
      data-copy-state={copyState}
      onClick={copyAddress}
    >
      {!tile && (
        <code>
          {/* On a narrow card a long address breaks before its port, not mid-word. */}
          {host}
          <wbr />:{port}
        </code>
      )}
      {copyState === "copied" ? (
        <Check size={16} aria-hidden="true" />
      ) : copyState === "failed" ? (
        <CircleAlert size={16} aria-hidden="true" />
      ) : (
        <Clipboard size={16} aria-hidden="true" />
      )}
    </Button>
  ) : (
    // A tile has no room for the sentence; it stays for assistive technology.
    <span className={tile ? "cjs-visually-hidden" : "server-card__unavailable"}>
      Connection address unavailable
    </span>
  );

  return (
    <Card
      className="server-card"
      padding="none"
      variant={server.playerCount > 0 ? "strong" : "default"}
      aria-labelledby={headingId}
      data-layout={layout}
      data-populated={server.playerCount > 0}
    >
      <div className="server-card__visual">
        {/* A list row carries no map art; its map name previews it instead. */}
        {layout !== "row" && imageSources && !imageFailed && (
          <img
            className="server-card__visual-image"
            // The tile's art is small enough for the thumbnail alone.
            src={tile ? imageSources.thumbnail : imageSources.card}
            srcSet={tile ? undefined : imageSources.srcSet}
            sizes={tile ? undefined : "(max-width: 48rem) 100vw, 33vw"}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
          />
        )}
        <header className="server-card__header">
          <CountryFlag
            className="server-card__country"
            code={country.code}
            label={country.name}
            // A row's flag stands beside two lines of text; the card's sits on the art.
            size={layout === "row" ? "medium" : "large"}
          />
          <h2 id={headingId}>{server.domain}</h2>
          {/* The card keeps its address on the art, under the domain it belongs to. */}
          {layout === "card" && addressControl}
          <span
            className="server-card__status"
            data-state={server.online ? "online" : "offline"}
            data-tooltip={statusLabel}
            role="img"
            aria-label={`Server ${statusLabel.toLowerCase()}`}
          />
        </header>

        <div className="server-card__map">
          {showGame && (
            <span className="server-card__game" data-game={server.game}>
              {server.game.toUpperCase()}
            </span>
          )}
          {server.mapId !== null && server.game === "cod2" ? (
            <a href={mapDetailPath(server.mapId, { lookup: "cpid", source })} {...previewHandlers}>
              <span>{server.mapName}</span>
            </a>
          ) : (
            <strong {...previewHandlers}>{server.mapName}</strong>
          )}
          {/* Decorative: the map name is its accessible name. It stays invisible until
              it has loaded, so a missing image never shows as an empty frame. */}
          {preview && imageSources && !imageFailed && (
            <img
              className="server-card__preview"
              src={imageSources.card}
              srcSet={imageSources.srcSet}
              sizes="20rem"
              alt=""
              decoding="async"
              data-loaded={previewLoaded || undefined}
              data-placement={preview}
              onLoad={() => setPreviewLoaded(true)}
              onError={() => setImageFailed(true)}
            />
          )}
          {server.playerCount > 0 && (
            <span className="server-card__count">
              <Users size={16} aria-hidden="true" />
              {server.playerCount}
              <VisuallyHidden>
                {server.playerCount === 1 ? " player online" : " players online"}
              </VisuallyHidden>
            </span>
          )}
        </div>
      </div>

      <div className="server-card__body">
        {layout !== "card" && addressControl}

        {!tile && (
          <ServerRoster
            players={server.players ?? []}
            rosterKnown={server.players !== null}
            source={source}
            totalPlayers={server.playerCount}
          />
        )}

        <span className="cjs-visually-hidden" role="status" aria-live="polite">
          {copyState === "copied"
            ? `${server.connectionAddress} copied to clipboard.`
            : copyState === "failed"
              ? "The server address could not be copied."
              : ""}
        </span>
      </div>
    </Card>
  );
}

function getServerCountry(domain: string) {
  const regionKey = domain.split(".")[0]?.toLowerCase() ?? "";
  const country = serverCountries[regionKey];
  if (!country) return { code: null, name: "Server region unavailable" };
  return { code: country.code, name: country.name };
}

/** 90+ are the real power levels; 60-89 carry some power; below that is everyone else. */
function adminTier(level: number) {
  return level >= 90 ? "top" : level >= 60 ? "mid" : "low";
}

function ServerRoster({
  players,
  rosterKnown,
  source,
  totalPlayers,
}: {
  players: readonly ServerPlayerViewModel[];
  rosterKnown: boolean;
  source: SourceId;
  totalPlayers: number;
}) {
  if (!rosterKnown || players.length === 0) {
    return <p className="server-card__roster-empty">Server empty</p>;
  }

  return (
    <div className="server-card__roster">
      <ul aria-label="Players">
        {players.map((player, index) => (
          <li key={`${player.id ?? player.name}:${index}`}>
            {player.id === null ? (
              <CodPlayerName value={player.name} />
            ) : (
              <Link href={playerDetailPath(player.id, source)} variant="player">
                <CodPlayerName value={player.name} />
              </Link>
            )}
            {player.id !== null && player.admin > 0 && (
              <Badge
                className="server-card__admin"
                data-tier={adminTier(player.admin)}
                style={{ "--admin-level": player.admin } as CSSProperties}
                title={`Admin level ${player.admin}`}
              >
                <VisuallyHidden>Admin level </VisuallyHidden>
                {player.admin}
              </Badge>
            )}
            {player.ping !== null && (
              <small data-quality={pingQuality(player.ping)}>{player.ping} ms</small>
            )}
          </li>
        ))}
      </ul>
      {totalPlayers > players.length && <p>+{totalPlayers - players.length} more</p>}
    </div>
  );
}
