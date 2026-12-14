import React from "react";
import {
  Anchor,
  Award,
  Axe,
  Bell,
  Bird,
  Castle,
  Compass,
  Crosshair,
  Crown,
  Diamond,
  Feather,
  Flag,
  Flame,
  Flower,
  Flower2,
  Gem,
  Hammer,
  Heart,
  Key,
  Leaf,
  Medal,
  Moon,
  Rocket,
  Shield,
  ShieldCheck,
  ShieldHalf,
  ShieldPlus,
  Snowflake,
  Sparkle,
  Sparkles,
  Star,
  Sun,
  Sword,
  Swords,
  Target,
  Trophy,
  Zap
} from "lucide-react";
import { MemberRankId, SectionIconId } from "../types";

export type RankLabelKey =
  | "rankShield"
  | "rankShieldCheck"
  | "rankShieldPlus"
  | "rankShieldHalf"
  | "rankCrown"
  | "rankCastle"
  | "rankKey"
  | "rankFlag"
  | "rankStar"
  | "rankSparkles"
  | "rankSparkle"
  | "rankSun"
  | "rankMoon"
  | "rankGem"
  | "rankDiamond"
  | "rankAward"
  | "rankMedal"
  | "rankTrophy"
  | "rankSwords"
  | "rankSword"
  | "rankAxe"
  | "rankFlame"
  | "rankZap"
  | "rankCrosshair"
  | "rankFlower"
  | "rankRose"
  | "rankHeart"
  | "rankFeather"
  | "rankLeaf"
  | "rankSnowflake"
  | "rankBird"
  | "rankRocket";

export const MEMBER_RANK_OPTIONS: Array<{ id: MemberRankId; labelKey: RankLabelKey }> = [
  { id: "shield", labelKey: "rankShield" },
  { id: "shield_check", labelKey: "rankShieldCheck" },
  { id: "shield_plus", labelKey: "rankShieldPlus" },
  { id: "shield_half", labelKey: "rankShieldHalf" },
  { id: "crown", labelKey: "rankCrown" },
  { id: "castle", labelKey: "rankCastle" },
  { id: "key", labelKey: "rankKey" },
  { id: "flag", labelKey: "rankFlag" },
  { id: "star", labelKey: "rankStar" },
  { id: "sparkles", labelKey: "rankSparkles" },
  { id: "sparkle", labelKey: "rankSparkle" },
  { id: "sun", labelKey: "rankSun" },
  { id: "moon", labelKey: "rankMoon" },
  { id: "gem", labelKey: "rankGem" },
  { id: "diamond", labelKey: "rankDiamond" },
  { id: "award", labelKey: "rankAward" },
  { id: "medal", labelKey: "rankMedal" },
  { id: "trophy", labelKey: "rankTrophy" },
  { id: "swords", labelKey: "rankSwords" },
  { id: "sword", labelKey: "rankSword" },
  { id: "axe", labelKey: "rankAxe" },
  { id: "flame", labelKey: "rankFlame" },
  { id: "zap", labelKey: "rankZap" },
  { id: "crosshair", labelKey: "rankCrosshair" },
  { id: "flower", labelKey: "rankFlower" },
  { id: "rose", labelKey: "rankRose" },
  { id: "heart", labelKey: "rankHeart" },
  { id: "feather", labelKey: "rankFeather" },
  { id: "leaf", labelKey: "rankLeaf" },
  { id: "snowflake", labelKey: "rankSnowflake" },
  { id: "bird", labelKey: "rankBird" },
  { id: "rocket", labelKey: "rankRocket" }
];

export const SECTION_ICON_OPTIONS: SectionIconId[] = [
  "swords",
  "sword",
  "shield",
  "shield_check",
  "shield_plus",
  "shield_half",
  "crown",
  "castle",
  "flag",
  "star",
  "sparkles",
  "sparkle",
  "sun",
  "moon",
  "flame",
  "trophy",
  "medal",
  "award",
  "gem",
  "diamond",
  "zap",
  "crosshair",
  "target",
  "axe",
  "hammer",
  "heart",
  "flower",
  "rose",
  "feather",
  "leaf",
  "snowflake",
  "bird",
  "rocket",
  "bell",
  "compass",
  "anchor"
];

export const MemberRankIcon: React.FC<{
  rank?: MemberRankId;
  className?: string;
  style?: React.CSSProperties;
}> = ({ rank = "award", className = "w-3.5 h-3.5", style }) => {
  switch (rank) {
    case "shield":
      return <Shield className={className} style={style} />;
    case "shield_check":
      return <ShieldCheck className={className} style={style} />;
    case "shield_plus":
      return <ShieldPlus className={className} style={style} />;
    case "shield_half":
      return <ShieldHalf className={className} style={style} />;
    case "crown":
      return <Crown className={className} style={style} />;
    case "castle":
      return <Castle className={className} style={style} />;
    case "key":
      return <Key className={className} style={style} />;
    case "flag":
      return <Flag className={className} style={style} />;
    case "star":
      return <Star className={className} style={style} />;
    case "sparkles":
      return <Sparkles className={className} style={style} />;
    case "sparkle":
      return <Sparkle className={className} style={style} />;
    case "sun":
      return <Sun className={className} style={style} />;
    case "moon":
      return <Moon className={className} style={style} />;
    case "gem":
      return <Gem className={className} style={style} />;
    case "diamond":
      return <Diamond className={className} style={style} />;
    case "medal":
      return <Medal className={className} style={style} />;
    case "trophy":
      return <Trophy className={className} style={style} />;
    case "swords":
      return <Swords className={className} style={style} />;
    case "sword":
      return <Sword className={className} style={style} />;
    case "axe":
      return <Axe className={className} style={style} />;
    case "flame":
      return <Flame className={className} style={style} />;
    case "zap":
      return <Zap className={className} style={style} />;
    case "crosshair":
      return <Crosshair className={className} style={style} />;
    case "flower":
      return <Flower2 className={className} style={style} />;
    case "rose":
      return <Flower className={className} style={style} />;
    case "heart":
      return <Heart className={className} style={style} />;
    case "feather":
      return <Feather className={className} style={style} />;
    case "leaf":
      return <Leaf className={className} style={style} />;
    case "snowflake":
      return <Snowflake className={className} style={style} />;
    case "bird":
      return <Bird className={className} style={style} />;
    case "rocket":
      return <Rocket className={className} style={style} />;
    case "award":
    default:
      return <Award className={className} style={style} />;
  }
};

export const SectionEmblemIcon: React.FC<{
  icon?: SectionIconId;
  className?: string;
  style?: React.CSSProperties;
}> = ({ icon = "sparkles", className = "w-3.5 h-3.5", style }) => {
  switch (icon) {
    case "swords":
      return <Swords className={className} style={style} />;
    case "sword":
      return <Sword className={className} style={style} />;
    case "shield":
      return <Shield className={className} style={style} />;
    case "shield_check":
      return <ShieldCheck className={className} style={style} />;
    case "shield_plus":
      return <ShieldPlus className={className} style={style} />;
    case "shield_half":
      return <ShieldHalf className={className} style={style} />;
    case "crown":
      return <Crown className={className} style={style} />;
    case "castle":
      return <Castle className={className} style={style} />;
    case "flag":
      return <Flag className={className} style={style} />;
    case "star":
      return <Star className={className} style={style} />;
    case "sparkle":
      return <Sparkle className={className} style={style} />;
    case "sun":
      return <Sun className={className} style={style} />;
    case "moon":
      return <Moon className={className} style={style} />;
    case "flame":
      return <Flame className={className} style={style} />;
    case "trophy":
      return <Trophy className={className} style={style} />;
    case "medal":
      return <Medal className={className} style={style} />;
    case "award":
      return <Award className={className} style={style} />;
    case "gem":
      return <Gem className={className} style={style} />;
    case "diamond":
      return <Diamond className={className} style={style} />;
    case "zap":
      return <Zap className={className} style={style} />;
    case "crosshair":
      return <Crosshair className={className} style={style} />;
    case "target":
      return <Target className={className} style={style} />;
    case "axe":
      return <Axe className={className} style={style} />;
    case "hammer":
      return <Hammer className={className} style={style} />;
    case "heart":
      return <Heart className={className} style={style} />;
    case "flower":
      return <Flower2 className={className} style={style} />;
    case "rose":
      return <Flower className={className} style={style} />;
    case "feather":
      return <Feather className={className} style={style} />;
    case "leaf":
      return <Leaf className={className} style={style} />;
    case "snowflake":
      return <Snowflake className={className} style={style} />;
    case "bird":
      return <Bird className={className} style={style} />;
    case "rocket":
      return <Rocket className={className} style={style} />;
    case "bell":
      return <Bell className={className} style={style} />;
    case "compass":
      return <Compass className={className} style={style} />;
    case "anchor":
      return <Anchor className={className} style={style} />;
    case "sparkles":
    default:
      return <Sparkles className={className} style={style} />;
  }
};
