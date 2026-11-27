import { useMemo } from "react";
import { View } from "react-native";
import Svg, { Ellipse, G, Path } from "react-native-svg";

import { AppText } from "@/components/ui/text";
import { useTheme } from "@/theme";

/**
 * Muscle heatmap for the mid-workout exercise guide (card #48).
 *
 * Both figures are the dataset explorer's own diagrams, ported mechanically
 * from `frontend/src/components/training/anatomySvg.ts` — that web file stays
 * the single source of the d-strings. Every interactive path carries its
 * dataset `heatmap_id`; ids with no region (the dormant `deep_core`) simply
 * have no path and are ignored, so an unknown vocabulary entry can never break
 * the figure.
 *
 * The diagram is decorative: the muscle names above it carry the meaning, so
 * the whole panel is hidden from the accessibility tree.
 */

interface MuscleRegion {
  id: string;
  d: string;
}

const ANTERIOR_BASE_PATHS = [
  "M91 14 C91 7, 109 7, 109 14 C109 25, 106 38, 100 42 C94 38, 91 25, 91 14 Z",
  "M96 42 L104 42 L105 54 L95 54 Z",
  "M47 186 C44 194, 43 206, 46 214 C48 217, 52 216, 54 208 C55 200, 56 192, 55 186 Z",
  "M153 186 C156 194, 157 206, 154 214 C152 217, 148 216, 146 208 C145 200, 144 192, 145 186 Z",
  "M75 366 C73 376, 70 388, 76 394 C82 395, 87 392, 87 380 C87 372, 85 366, 85 366 Z",
  "M125 366 C127 376, 130 388, 124 394 C118 395, 113 392, 113 380 C113 372, 115 366, 115 366 Z",
] as const;

const ANTERIOR_BASE_ELLIPSES = [
  { cx: 83, cy: 272, rx: 5.5, ry: 6.5 },
  { cx: 117, cy: 272, rx: 5.5, ry: 6.5 },
] as const;

const ANTERIOR_ACCENT = "M72 58 Q100 64 100 64 Q100 64 128 58";

const ANTERIOR_MUSCLES: readonly MuscleRegion[] = [
  { id: "traps", d: "M88 44 C88 44, 93 42, 95 42 L94 56 C90 56, 78 57, 74 58 C78 53, 84 48, 88 44 Z" },
  { id: "traps", d: "M112 44 C112 44, 107 42, 105 42 L106 56 C110 56, 122 57, 126 58 C122 53, 116 48, 112 44 Z" },
  { id: "deltoid_anterior", d: "M72 58 C68 62, 65 72, 67 82 C71 82, 77 78, 80 72 C80 66, 78 60, 72 58 Z" },
  { id: "deltoid_anterior", d: "M128 58 C132 62, 135 72, 133 82 C129 82, 123 78, 120 72 C120 66, 122 60, 128 58 Z" },
  { id: "deltoid_lateral", d: "M66 59 C60 66, 57 78, 60 88 C64 86, 67 83, 67 80 C65 72, 67 64, 66 59 Z" },
  { id: "deltoid_lateral", d: "M134 59 C140 66, 143 78, 140 88 C136 86, 133 83, 133 80 C135 72, 133 64, 134 59 Z" },
  { id: "chest", d: "M74 60 C80 61, 95 65, 98 67 L98 94 C92 98, 80 98, 74 90 C70 85, 71 74, 74 60 Z" },
  { id: "chest", d: "M126 60 C120 61, 105 65, 102 67 L102 94 C108 98, 120 98, 126 90 C130 85, 129 74, 126 60 Z" },
  { id: "biceps", d: "M62 88 C57 98, 56 114, 58 128 C64 128, 69 122, 70 114 C71 104, 69 94, 62 88 Z" },
  { id: "biceps", d: "M138 88 C143 98, 144 114, 142 128 C136 128, 131 122, 130 114 C129 104, 131 94, 138 88 Z" },
  { id: "forearms_front", d: "M57 129 C52 142, 47 162, 49 184 C53 184, 58 178, 61 168 C64 154, 66 140, 64 129 Z" },
  { id: "forearms_front", d: "M143 129 C148 142, 153 162, 151 184 C147 184, 142 178, 139 168 C136 154, 134 140, 136 129 Z" },
  { id: "serratus", d: "M74 94 C71 102, 70 116, 73 126 C76 124, 79 118, 79 110 C78 104, 77 98, 74 94 Z" },
  { id: "serratus", d: "M126 94 C129 102, 130 116, 127 126 C124 124, 121 118, 121 110 C122 104, 123 98, 126 94 Z" },
  { id: "abs", d: "M85 96 C88 96, 97 97, 98 97 L98 111 C96 112, 87 112, 84 110 C83 104, 84 99, 85 96 Z" },
  { id: "abs", d: "M115 96 C112 96, 103 97, 102 97 L102 111 C104 112, 113 112, 116 110 C117 104, 116 99, 115 96 Z" },
  { id: "abs", d: "M84 114 C88 114, 97 114, 98 114 L98 130 C95 131, 86 130, 84 128 C83 122, 83 118, 84 114 Z" },
  { id: "abs", d: "M116 114 C112 114, 103 114, 102 114 L102 130 C105 131, 114 130, 116 128 C117 122, 117 118, 116 114 Z" },
  { id: "abs", d: "M85 132 C89 132, 97 132, 98 133 L98 152 C94 154, 88 151, 87 146 C85 140, 85 136, 85 132 Z" },
  { id: "abs", d: "M115 132 C111 132, 103 132, 102 133 L102 152 C106 154, 112 151, 113 146 C115 140, 115 136, 115 132 Z" },
  { id: "obliques", d: "M74 128 C73 138, 73 150, 78 160 C83 156, 85 148, 85 138 C80 133, 76 130, 74 128 Z" },
  { id: "obliques", d: "M126 128 C127 138, 127 150, 122 160 C117 156, 115 148, 115 138 C120 133, 124 130, 126 128 Z" },
  { id: "hip_flexors", d: "M86 153 C83 162, 80 172, 84 180 C89 176, 93 170, 95 162 C94 156, 90 154, 86 153 Z" },
  { id: "hip_flexors", d: "M114 153 C117 162, 120 172, 116 180 C111 176, 107 170, 105 162 C106 156, 110 154, 114 153 Z" },
  { id: "abductors", d: "M74 160 C71 172, 69 188, 71 202 C76 198, 78 188, 79 178 C79 168, 77 162, 74 160 Z" },
  { id: "abductors", d: "M126 160 C129 172, 131 188, 129 202 C124 198, 122 188, 121 178 C121 168, 123 162, 126 160 Z" },
  { id: "adductors", d: "M94 172 C91 188, 90 214, 92 236 C96 232, 98 218, 98 198 C98 184, 96 176, 94 172 Z" },
  { id: "adductors", d: "M106 172 C109 188, 110 214, 108 236 C104 232, 102 218, 102 198 C102 184, 104 176, 106 172 Z" },
  { id: "quadriceps", d: "M79 178 C72 198, 71 228, 75 264 C80 266, 85 264, 86 256 C89 240, 93 216, 92 178 C88 176, 82 176, 79 178 Z" },
  { id: "quadriceps", d: "M121 178 C128 198, 129 228, 125 264 C120 266, 115 264, 114 256 C111 240, 107 216, 108 178 C112 176, 118 176, 121 178 Z" },
  { id: "shins", d: "M78 280 C74 302, 73 334, 77 362 C81 362, 85 358, 86 348 C88 326, 88 300, 86 280 Z" },
  { id: "shins", d: "M122 280 C126 302, 127 334, 123 362 C119 362, 115 358, 114 348 C112 326, 112 300, 114 280 Z" },
];

const POSTERIOR_BASE_PATHS = [
  "M91 14 C91 7, 109 7, 109 14 C109 25, 106 38, 100 42 C94 38, 91 25, 91 14 Z",
  "M96 42 L104 42 L105 52 L95 52 Z",
  "M47 186 C44 194, 43 206, 46 214 C48 217, 52 216, 54 208 C55 200, 56 192, 55 186 Z",
  "M153 186 C156 194, 157 206, 154 214 C152 217, 148 216, 146 208 C145 200, 144 192, 145 186 Z",
  "M75 366 C73 376, 72 388, 77 394 C83 395, 87 392, 87 380 C87 372, 85 366, 85 366 Z",
  "M125 366 C127 376, 128 388, 123 394 C117 395, 113 392, 113 380 C113 372, 115 366, 115 366 Z",
] as const;

const POSTERIOR_BASE_ELLIPSES = [
  { cx: 83, cy: 274, rx: 5, ry: 6 },
  { cx: 117, cy: 274, rx: 5, ry: 6 },
] as const;

const POSTERIOR_MUSCLES: readonly MuscleRegion[] = [
  { id: "traps", d: "M95 44 C96 44, 100 42, 100 42 C100 42, 104 44, 105 44 L118 56 C126 58, 128 62, 126 64 C120 64, 114 68, 110 76 L100 114 L90 76 C86 68, 80 64, 74 64 C72 62, 74 58, 82 56 Z" },
  { id: "deltoid_posterior", d: "M72 58 C68 62, 65 72, 67 82 C72 82, 77 78, 80 72 C80 66, 78 60, 72 58 Z" },
  { id: "deltoid_posterior", d: "M128 58 C132 62, 135 72, 133 82 C128 82, 123 78, 120 72 C120 66, 122 60, 128 58 Z" },
  { id: "deltoid_lateral", d: "M66 59 C60 66, 57 78, 60 88 C64 86, 67 83, 67 80 C65 72, 67 64, 66 59 Z" },
  { id: "deltoid_lateral", d: "M134 59 C140 66, 143 78, 140 88 C136 86, 133 83, 133 80 C135 72, 133 64, 134 59 Z" },
  { id: "triceps", d: "M62 88 C57 98, 56 114, 59 128 C65 128, 70 122, 71 114 C72 104, 70 94, 62 88 Z" },
  { id: "triceps", d: "M138 88 C143 98, 144 114, 141 128 C135 128, 130 122, 129 114 C128 104, 130 94, 138 88 Z" },
  { id: "forearms_back", d: "M57 129 C52 142, 47 162, 49 184 C53 184, 58 178, 61 168 C64 154, 66 140, 64 129 Z" },
  { id: "forearms_back", d: "M143 129 C148 142, 153 162, 151 184 C147 184, 142 178, 139 168 C136 154, 134 140, 136 129 Z" },
  { id: "rhomboids", d: "M84 78 L98 84 L98 108 L86 100 C83 92, 83 84, 84 78 Z" },
  { id: "rhomboids", d: "M116 78 L102 84 L102 108 L114 100 C117 92, 117 84, 116 78 Z" },
  { id: "lats", d: "M72 88 C68 104, 70 128, 80 144 C86 136, 90 124, 91 114 C84 102, 78 94, 72 88 Z" },
  { id: "lats", d: "M128 88 C132 104, 130 128, 120 144 C114 136, 110 124, 109 114 C116 102, 122 94, 128 88 Z" },
  { id: "lower_back", d: "M91 116 L98 116 L98 160 L88 156 C88 144, 89 130, 91 116 Z" },
  { id: "lower_back", d: "M109 116 L102 116 L102 160 L112 156 C112 144, 111 130, 109 116 Z" },
  { id: "gluteus_medius", d: "M74 158 C72 166, 72 178, 76 186 C82 180, 86 172, 87 162 C82 159, 78 158, 74 158 Z" },
  { id: "gluteus_medius", d: "M126 158 C128 166, 128 178, 124 186 C118 180, 114 172, 113 162 C118 159, 122 158, 126 158 Z" },
  { id: "glutes", d: "M76 184 C71 198, 74 218, 83 228 C91 232, 98 226, 98 206 L98 164 C92 166, 82 172, 76 184 Z" },
  { id: "glutes", d: "M124 184 C129 198, 126 218, 117 228 C109 232, 102 226, 102 206 L102 164 C108 166, 118 172, 124 184 Z" },
  { id: "hamstrings", d: "M78 230 C72 248, 73 268, 76 276 C81 278, 85 274, 87 266 C90 252, 92 240, 93 230 Z" },
  { id: "hamstrings", d: "M122 230 C128 248, 127 268, 124 276 C119 278, 115 274, 113 266 C110 252, 108 240, 107 230 Z" },
  { id: "calves", d: "M75 280 C70 298, 71 324, 76 342 C81 342, 87 336, 88 322 C89 306, 89 292, 86 280 Z" },
  { id: "calves", d: "M125 280 C130 298, 129 324, 124 342 C119 342, 113 336, 112 322 C111 306, 111 292, 114 280 Z" },
  { id: "calves_lower", d: "M77 344 C76 352, 75 360, 78 366 C83 366, 86 362, 86 354 C86 348, 84 346, 77 344 Z" },
  { id: "calves_lower", d: "M123 344 C124 352, 125 360, 122 366 C117 366, 114 362, 114 354 C114 348, 116 346, 123 344 Z" },
];

export interface MuscleHeatmapProps {
  /** Dataset `heatmap_id`s of the primary muscles. */
  primaryIds: string[];
  /** Dataset `heatmap_id`s of the assisting muscles (primary wins on overlap). */
  secondaryIds: string[];
}

export function MuscleHeatmap({ primaryIds, secondaryIds }: MuscleHeatmapProps) {
  const theme = useTheme();
  const primary = useMemo(() => new Set(primaryIds), [primaryIds]);
  const secondary = useMemo(() => new Set(secondaryIds), [secondaryIds]);

  const baseFill = theme.colors.heatSilhouette;
  const baseStroke = theme.colors.heatSeam;
  const primaryFill = theme.colors.heatPrimary;
  const secondaryFill = theme.colors.heatSecondary;
  const activeStroke = theme.colors.inverseMuted;

  const fillFor = (id: string) =>
    primary.has(id) ? primaryFill : secondary.has(id) ? secondaryFill : baseFill;
  const strokeFor = (id: string) =>
    primary.has(id) || secondary.has(id) ? activeStroke : baseStroke;
  const widthFor = (id: string) => (primary.has(id) ? 1.6 : secondary.has(id) ? 1.3 : 1.2);

  const figures = [
    {
      key: "anterior",
      label: "نمای روبه‌رو",
      basePaths: ANTERIOR_BASE_PATHS,
      ellipses: ANTERIOR_BASE_ELLIPSES,
      accent: ANTERIOR_ACCENT as string | null,
      muscles: ANTERIOR_MUSCLES,
    },
    {
      key: "posterior",
      label: "نمای پشت",
      basePaths: POSTERIOR_BASE_PATHS,
      ellipses: POSTERIOR_BASE_ELLIPSES,
      accent: null,
      muscles: POSTERIOR_MUSCLES,
    },
  ];

  return (
    <View
      testID="muscle-heatmap"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: "100%",
        backgroundColor: theme.colors.inverseSurface,
        borderRadius: theme.radius.lg,
        padding: theme.spacing.md,
        gap: theme.spacing.sm,
      }}
    >
      <View style={{ flexDirection: "row", gap: theme.spacing.md }}>
        {figures.map((figure) => (
          <View key={figure.key} style={{ flex: 1, gap: 4 }}>
            <View style={{ width: "100%", aspectRatio: 200 / 410 }}>
              <Svg width="100%" height="100%" viewBox="0 0 200 410">
                <G>
                  {figure.basePaths.map((d, index) => (
                    <Path
                      key={`base-${index}`}
                      testID="muscle-silhouette"
                      d={d}
                      fill={baseFill}
                      stroke={baseStroke}
                      strokeWidth={1.2}
                    />
                  ))}
                  {figure.ellipses.map((ellipse, index) => (
                    <Ellipse
                      key={`joint-${index}`}
                      testID="muscle-silhouette"
                      cx={ellipse.cx}
                      cy={ellipse.cy}
                      rx={ellipse.rx}
                      ry={ellipse.ry}
                      fill={baseFill}
                      stroke={baseStroke}
                      strokeWidth={1.2}
                    />
                  ))}
                  {figure.accent ? (
                    <Path
                      d={figure.accent}
                      fill="none"
                      stroke={theme.colors.heatSeam}
                      strokeWidth={1.6}
                      strokeLinecap="round"
                    />
                  ) : null}
                  {figure.muscles.map((muscle, index) => (
                    <Path
                      key={`${muscle.id}-${index}`}
                      testID={`muscle-region-${muscle.id}`}
                      d={muscle.d}
                      fill={fillFor(muscle.id)}
                      stroke={strokeFor(muscle.id)}
                      strokeWidth={widthFor(muscle.id)}
                    />
                  ))}
                </G>
              </Svg>
            </View>
            <AppText
              variant="overline"
              center
              style={{ color: theme.colors.inverseMuted }}
            >
              {figure.label}
            </AppText>
          </View>
        ))}
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: theme.spacing.lg,
          borderTopWidth: 1,
          borderTopColor: theme.colors.inverseRaised,
          paddingTop: theme.spacing.sm,
        }}
      >
        <LegendDot testID="muscle-legend-primary" color={primaryFill} label="عضله اصلی" />
        <LegendDot testID="muscle-legend-secondary" color={secondaryFill} label="عضله کمکی" />
      </View>
    </View>
  );
}

function LegendDot({
  testID,
  color,
  label,
}: {
  testID: string;
  color: string;
  label: string;
}) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View
        testID={testID}
        style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }}
      />
      <AppText variant="overline" style={{ color: theme.colors.inverseMuted }}>
        {label}
      </AppText>
    </View>
  );
}
