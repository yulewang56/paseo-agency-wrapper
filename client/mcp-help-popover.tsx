import { useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import type { AgencyMcpItem } from "../shared/mcps.ts";

export interface McpCatalogViewState {
  mcps: readonly AgencyMcpItem[];
  fetchedAt: string | null;
  loading: boolean;
  error: string | null;
}

export interface PopoverAnchor {
  relX: number;
  relY: number;
  triggerHeight: number;
  rootWidth: number;
  rootHeight: number;
}

export function extractConfiguredMcpNames(text: string): Set<string> {
  const names = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    const body = colon >= 0 ? line.slice(colon + 1).trim() : line;
    const first = body.split(/\s+/)[0];
    if (first) names.add(first);
  }
  return names;
}

function formatFetchedTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

interface CatalogBodyProps {
  theme: PluginHostProps["theme"];
  compact: boolean;
  state: McpCatalogViewState;
  configuredNames: ReadonlySet<string>;
  onRefresh: () => void;
  onAddMcp: (name: string) => void;
  onClose: () => void;
  showHeader?: boolean;
  onFilterFocusChange?: (focused: boolean) => void;
}

function McpCatalogBody({
  theme,
  compact,
  state,
  configuredNames,
  onRefresh,
  onAddMcp,
  onClose,
  showHeader = true,
  onFilterFocusChange,
}: CatalogBodyProps) {
  const [query, setQuery] = useState("");
  const colors = theme.colors;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return state.mcps;
    return state.mcps.filter((item) =>
      item.name.toLowerCase().includes(needle) || item.description.toLowerCase().includes(needle));
  }, [query, state.mcps]);

  const updatedLabel = formatFetchedTime(state.fetchedAt);

  return (
    <View style={{ gap: 10 }}>
      {showHeader && (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
            <Text style={{ color: colors.foreground, fontSize: 14, fontWeight: "600" }}>
              Supported Agency MCPs
            </Text>
            {state.mcps.length > 0 && (
              <View style={{
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 999,
                backgroundColor: colors.surface2,
                borderWidth: 1,
                borderColor: colors.border,
              }}>
                <Text style={{ color: colors.foregroundMuted, fontSize: 11, fontWeight: "600" }}>
                  {state.mcps.length}
                </Text>
              </View>
            )}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh supported Agency MCPs"
              accessibilityState={{ disabled: state.loading, busy: state.loading }}
              disabled={state.loading}
              onPress={onRefresh}
              hitSlop={6}
              style={({ pressed }) => ({
                padding: 4,
                borderRadius: 6,
                opacity: state.loading ? 0.45 : pressed ? 0.65 : 1,
              })}
            >
              <Icon name="RefreshCw" size={14} color={colors.foregroundMuted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close supported Agency MCPs"
              onPress={onClose}
              hitSlop={6}
              style={({ pressed }) => ({
                padding: 4,
                borderRadius: 6,
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <Icon name="X" size={14} color={colors.foregroundMuted} />
            </Pressable>
          </View>
        </View>
      )}

      {state.mcps.length > 0 && (
        <TextInput
          accessibilityLabel="Filter supported Agency MCPs"
          value={query}
          onChangeText={setQuery}
          onFocus={() => onFilterFocusChange?.(true)}
          onBlur={() => onFilterFocusChange?.(false)}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Filter MCPs..."
          placeholderTextColor={colors.foregroundMuted}
          style={{
            color: colors.foreground,
            backgroundColor: colors.surface0,
            borderColor: colors.border,
            borderWidth: 1,
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 6,
            fontSize: 13,
          }}
        />
      )}

      {state.loading && state.mcps.length === 0 && (
        <Text style={{ color: colors.foregroundMuted, fontSize: 13, paddingVertical: 12 }}>
          Loading supported MCPs from Agency...
        </Text>
      )}

      {!!state.error && (
        <Text
          accessibilityRole="alert"
          selectable
          style={{
            color: state.mcps.length > 0 ? colors.statusWarning : colors.statusDanger,
            fontSize: 12,
            lineHeight: 18,
          }}
        >
          {state.error}
        </Text>
      )}

      {state.mcps.length > 0 && (
        <ScrollView
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          style={{ maxHeight: compact ? 380 : 250 }}
          contentContainerStyle={{ gap: 4 }}
        >
          {filtered.length === 0 ? (
            <Text style={{ color: colors.foregroundMuted, fontSize: 12, paddingVertical: 8 }}>
              No MCPs match "{query.trim()}".
            </Text>
          ) : (
            filtered.map((item) => {
              const added = configuredNames.has(item.name);
              return (
                <Pressable
                  key={item.name}
                  accessibilityRole="button"
                  accessibilityLabel={added ? `${item.name}, already added` : `Add ${item.name} MCP`}
                  disabled={added}
                  onPress={() => onAddMcp(item.name)}
                  style={({ pressed }) => ({
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.surface2 : colors.surface0,
                    gap: 2,
                  })}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <Text style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>
                      {item.name}
                    </Text>
                    <Text style={{
                      color: added ? colors.statusSuccess : colors.accent,
                      fontSize: 11,
                      fontWeight: "600",
                    }}>
                      {added ? "Added" : "+ Add"}
                    </Text>
                  </View>
                  {!!item.description && (
                    <Text
                      numberOfLines={2}
                      style={{ color: colors.foregroundMuted, fontSize: 12, lineHeight: 17 }}
                    >
                      {item.description}
                    </Text>
                  )}
                </Pressable>
              );
            })
          )}
        </ScrollView>
      )}

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 11, lineHeight: 16, flex: 1 }}>
          Click an MCP to add it, or type flags like ado --organization myorg.
        </Text>
        {updatedLabel && (
          <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>
            Updated {updatedLabel}
          </Text>
        )}
      </View>
    </View>
  );
}

export interface McpHelpOverlayProps {
  theme: PluginHostProps["theme"];
  compact: boolean;
  open: boolean;
  anchor: PopoverAnchor | null;
  state: McpCatalogViewState;
  configuredNames: ReadonlySet<string>;
  onRefresh: () => void;
  onAddMcp: (name: string) => void;
  onClose: () => void;
  onHoverIn: () => void;
  onHoverOut: () => void;
  onFilterFocusChange: (focused: boolean) => void;
}

export function McpHelpOverlay({
  theme,
  compact,
  open,
  anchor,
  state,
  configuredNames,
  onRefresh,
  onAddMcp,
  onClose,
  onHoverIn,
  onHoverOut,
  onFilterFocusChange,
}: McpHelpOverlayProps) {
  const colors = theme.colors;

  if (compact) {
    return (
      <Modal
        title="Supported Agency MCPs"
        icon={<Icon name="CircleHelp" size={18} color={colors.foregroundMuted} />}
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <Modal.Content>
          <View style={{ flexDirection: "row", justifyContent: "flex-end", marginBottom: 4 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh supported Agency MCPs"
              disabled={state.loading}
              onPress={onRefresh}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface1,
                opacity: state.loading ? 0.45 : pressed ? 0.7 : 1,
              })}
            >
              <Icon name="RefreshCw" size={14} color={colors.foregroundMuted} />
              <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "600" }}>
                {state.loading ? "Refreshing..." : "Refresh"}
              </Text>
            </Pressable>
          </View>
          <McpCatalogBody
            theme={theme}
            compact
            showHeader={false}
            state={state}
            configuredNames={configuredNames}
            onRefresh={onRefresh}
            onAddMcp={onAddMcp}
            onClose={onClose}
          />
        </Modal.Content>
      </Modal>
    );
  }

  if (!open || !anchor) return null;

  const panelWidth = Math.min(440, Math.max(280, anchor.rootWidth));
  const left = Math.min(Math.max(0, anchor.relX - 12), Math.max(0, anchor.rootWidth - panelWidth));
  const openAbove = anchor.relY >= 240;

  return (
    <Pressable
      accessible={false}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      style={{
        position: "absolute",
        left,
        width: panelWidth,
        ...(openAbove
          ? { bottom: Math.max(8, anchor.rootHeight - anchor.relY + 8) }
          : { top: anchor.relY + anchor.triggerHeight + 8 }),
        zIndex: 100,
        elevation: 10,
        backgroundColor: colors.surface1,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: 12,
        padding: 14,
        shadowColor: "#000000",
        shadowOpacity: 0.24,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
      }}
    >
      <McpCatalogBody
        theme={theme}
        compact={false}
        state={state}
        configuredNames={configuredNames}
        onRefresh={onRefresh}
        onAddMcp={onAddMcp}
        onClose={onClose}
        onFilterFocusChange={onFilterFocusChange}
      />
    </Pressable>
  );
}
