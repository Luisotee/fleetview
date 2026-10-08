import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Boxes,
  Brain,
  Bug,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  Cloud,
  Command,
  Copy,
  Cpu,
  Database,
  Download,
  Eye,
  File,
  FileText,
  Filter,
  Flame,
  Globe,
  History,
  Image as ImageIcon,
  Key,
  Leaf,
  Link as LinkIcon,
  LoaderCircle,
  type LucideIcon,
  MessageCircle,
  Mic,
  MoreHorizontal,
  MoreVertical,
  Paperclip,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Save,
  Search,
  Send,
  Server,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  TriangleAlert,
  Upload,
  User,
  Users,
  X,
  Zap,
} from "lucide-react";

/** Map the design's icon names → lucide components. Brand icons are custom SVGs. */
const LUCIDE: Record<string, LucideIcon> = {
  search: Search,
  plus: Plus,
  x: X,
  check: Check,
  chevronDown: ChevronDown,
  chevronRight: ChevronRight,
  chevronLeft: ChevronLeft,
  arrowRight: ArrowRight,
  arrowUpRight: ArrowUpRight,
  more: MoreVertical,
  moreH: MoreHorizontal,
  filter: Filter,
  refresh: RefreshCw,
  bell: Bell,
  settings: Settings,
  activity: Activity,
  zap: Zap,
  pulse: Activity,
  alert: TriangleAlert,
  alertCircle: CircleAlert,
  checkCircle: CheckCircle2,
  clock: Clock,
  database: Database,
  server: Server,
  cpu: Cpu,
  cloud: Cloud,
  message: MessageCircle,
  send: Send,
  user: User,
  users: Users,
  file: File,
  fileText: FileText,
  upload: Upload,
  download: Download,
  trash: Trash2,
  audio: Mic,
  image: ImageIcon,
  copy: Copy,
  edit: Pencil,
  save: Save,
  power: Power,
  sparkle: Sparkles,
  globe: Globe,
  shield: Shield,
  key: Key,
  eye: Eye,
  history: History,
  loader: LoaderCircle,
  flame: Flame,
  leaf: Leaf,
  link: LinkIcon,
  command: Command,
  brain: Brain,
  building: Building2,
  fleet: Boxes,
  bug: Bug,
  paperclip: Paperclip,
};

type IconProps = {
  name: string;
  size?: number;
  className?: string;
  strokeWidth?: number;
};

/** Brand / custom glyphs not in lucide. Stroke-based, currentColor. */
function CustomGlyph({ name, size = 16, className, strokeWidth = 1.6 }: IconProps) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  switch (name) {
    case "logo":
      return (
        <svg {...common}>
          <path d="M4 7c4-2 8-2 16 0M4 12c4-2 8-2 16 0M4 17c4-2 8-2 16 0" />
        </svg>
      );
    case "whatsapp":
      return (
        <svg {...common}>
          <path d="M3 21l1.7-5A8.5 8.5 0 1 1 12 21H12a8.5 8.5 0 0 1-4-1L3 21z" />
          <path
            d="M8.5 9.5c0 4 3 6.5 6 6.5l1.5-1.5-2-1-1 1c-1.5-.5-2.5-1.5-3-3l1-1-1-2L8.5 8 8 9z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case "telegram":
      return (
        <svg {...common}>
          <path d="m22 3-9 17-2-7-8-3z" />
          <path d="m22 3-12 9" />
        </svg>
      );
    case "pdf":
      return (
        <svg {...common}>
          <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
          <path d="M14 3v6h6" />
          <text
            x="7.2"
            y="18"
            fontSize="6"
            fontWeight="700"
            fill="currentColor"
            stroke="none"
            fontFamily="ui-monospace, monospace"
          >
            PDF
          </text>
        </svg>
      );
    default:
      return <span style={{ width: size, height: size, display: "inline-block" }} />;
  }
}

/** Usage: <Icon name="refresh" size={14} className="…" />. Mirrors the design's <I/>. */
export function Icon({ name, size = 16, className, strokeWidth = 1.6 }: IconProps) {
  const Lucide = LUCIDE[name];
  if (Lucide) {
    return <Lucide size={size} className={className} strokeWidth={strokeWidth} aria-hidden />;
  }
  return <CustomGlyph name={name} size={size} className={className} strokeWidth={strokeWidth} />;
}
