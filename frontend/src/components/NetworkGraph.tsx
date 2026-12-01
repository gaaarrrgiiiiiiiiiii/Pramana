/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";
import React, { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";
import { Network, ArrowRight, X } from "lucide-react";
import type { NetworkData } from "@/lib/apiFetch";

// Premium color palette for node types
const NODE_COLORS: Record<string, string> = {
  investigator: "#aecab7",
  station: "#54a974",
  case: "#25c879",
  crime_group: "#90d6a8",
  reporting_area: "#54a974",
};

const NODE_SHAPES: Record<string, string> = {
  investigator: "ellipse",
  station:      "round-rectangle",
  case:         "hexagon",
  crime_group:  "diamond",
};

const NODE_SIZES: Record<string, number> = {
  investigator: 48,
  station:      52,
  case:         34,
  crime_group:  48,
};

export default function NetworkGraph({ data, historical = false }: { data: NetworkData | null; historical?: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef        = useRef<cytoscape.Core | null>(null);
  const [selectedPathNodes, setSelectedPathNodes] = useState<string[] | null>(null);

  useEffect(() => {
    // Guard: need both a valid container and real node data
    if (!containerRef.current || !data?.nodes?.length) return;

    // Build validated elements — filter any edge whose endpoints aren't in the node set
    const nodeIds = new Set<string>(data.nodes.map((n: any) => String(n.id)));

    const cyNodes: cytoscape.ElementDefinition[] = data.nodes.map((n: any) => ({
      group: "nodes" as const,
      data: { id: String(n.id), label: n.label ?? n.id, type: n.type ?? "case" },
    }));

    const cyEdges: cytoscape.ElementDefinition[] = (data.edges ?? [])
      .filter((e: any) => {
        const src = String(e.source);
        const tgt = String(e.target);
        return nodeIds.has(src) && nodeIds.has(tgt) && src !== tgt;
      })
      .map((e: any) => ({
        group: "edges" as const,
        data: {
          source: String(e.source),
          target: String(e.target),
          label:  e.label ?? "",
        },
      }));

    if (cyRef.current) {
      cyRef.current.destroy();
      cyRef.current = null;
    }

    const cy = cytoscape({
      container: containerRef.current,
      elements:  [...cyNodes, ...cyEdges],

      style: [
        {
          selector: "node",
          style: {
            "background-color": (ele: any) =>
              NODE_COLORS[(ele.data("type") as string)] ?? "#28d782",
            "background-opacity": 1,
            width:  (ele: any) => NODE_SIZES[(ele.data("type") as string)] ?? 36,
            height: (ele: any) => NODE_SIZES[(ele.data("type") as string)] ?? 36,
            shape:  (ele: any) =>
              (NODE_SHAPES[(ele.data("type") as string)] ?? "ellipse") as any,
            label:                "data(label)",
            color:                "#ffffff",
            "text-outline-color": "#080e0b",
            "text-outline-width": 3,
            "font-size":          11,
            "font-weight":        "bold",
            "text-valign":        "bottom",
            "text-halign":        "center",
            "text-margin-y":      8,
            "text-wrap":          "wrap",
            "text-max-width":     "110px",
            "border-width":       3,
            "border-color":       "#ffffff",
            "border-opacity":     0.8,
            "overlay-padding":    "12px",
            "overlay-opacity":    0.2,
            "overlay-color": (ele: any) => NODE_COLORS[(ele.data("type") as string)] ?? "#28d782",
            "transition-property": "opacity, border-color, border-width",
            "transition-duration": 0.3,
          } as any,
        },
        {
          selector: "edge",
          style: {
            "curve-style":             "bezier",
            width:                     2.5,
            "line-color":              "#314337",
            "line-opacity":            0.7,
            label:                     "data(label)",
            "font-size":               8,
            color:                     "#afc3b4",
            "text-background-opacity": 1,
            "text-background-color":   "#080e0b",
            "text-background-padding": "3px",
            "transition-property": "line-color, width, opacity",
            "transition-duration": 0.3,
          } as any,
        },
        {
          selector: "node:selected",
          style: {
            "border-color": "#ffffff",
            "border-width": 5,
            "border-opacity": 1,
            "overlay-opacity": 0.4,
          } as any,
        },
        {
          selector: "edge:selected",
          style: {
            "line-color": "#74ca96",
            width: 4,
            "line-opacity": 1,
          } as any,
        },
        /* Highlight path connection from leaf node to main entity */
        {
          selector: ".path-highlight",
          style: {
            "line-color": "#28d782",
            "target-arrow-color": "#28d782",
            width: 5,
            "line-opacity": 1,
            "border-color": "#28d782",
            "border-width": 5,
            "border-opacity": 1,
            "overlay-color": "#28d782",
            "overlay-opacity": 0.4,
            opacity: 1,
            "z-index": 999
          } as any,
        },
        {
          selector: "node.selected-leaf",
          style: {
            "border-color": "#a4efba",
            "border-width": 6,
            "overlay-color": "#a4efba",
            "overlay-opacity": 0.6,
            opacity: 1,
            "z-index": 1000
          } as any,
        },
        {
          selector: "node.main-entity-target",
          style: {
            "border-color": "#28d782",
            "border-width": 6,
            "overlay-color": "#28d782",
            "overlay-opacity": 0.6,
            opacity: 1,
            "z-index": 1000
          } as any,
        },
        {
          selector: ".path-dimmed",
          style: {
            opacity: 0.15,
            "text-opacity": 0.2,
          } as any,
        },
      ],

      layout: {
        name:          "breadthfirst",
        padding:       40,
        spacingFactor: 1.5,
        animate:       false,
        avoidOverlap:  true,
      } as any,

      minZoom:         0.05,
      maxZoom:         4,
      wheelSensitivity: 0.3,
    });

    // Node click/tap event listener: trace leaf node to main entity path
    const findMainEntityNode = () => {
      const targetTerm = (data.target || "").toLowerCase();
      let mainNode: any = null;

      if (targetTerm) {
        mainNode = cy.nodes().filter((n: any) => {
          const label = (n.data("label") || "").toLowerCase();
          const id = (n.data("id") || "").toLowerCase();
          return label.includes(targetTerm) || id.includes(targetTerm);
        })[0];
      }

      if (!mainNode) {
        const investigators = cy.nodes('[type = "investigator"]');
        if (investigators.length > 0) mainNode = investigators[0];
      }

      if (!mainNode) {
        let maxDeg = -1;
        cy.nodes().forEach((n: any) => {
          const d = n.degree();
          if (d > maxDeg) {
            maxDeg = d;
            mainNode = n;
          }
        });
      }

      return mainNode;
    };

    cy.on("tap", "node", (evt: any) => {
      const node = evt.target;
      const mainNode = findMainEntityNode();

      cy.elements().removeClass("path-highlight path-dimmed selected-leaf main-entity-target");

      if (!mainNode || mainNode.id() === node.id()) {
        const neighbors = node.closedNeighborhood();
        neighbors.addClass("path-highlight");
        node.addClass("main-entity-target");
        cy.elements().difference(neighbors).addClass("path-dimmed");
        setSelectedPathNodes([node.data("label")]);
        return;
      }

      // Compute shortest graph path connecting selected node (leaf) to main entity node
      const astar = cy.elements().aStar({
        root: node,
        goal: mainNode,
        directed: false,
      });

      if (astar.found) {
        const pathElems = astar.path;
        pathElems.addClass("path-highlight");
        node.addClass("selected-leaf");
        mainNode.addClass("main-entity-target");
        cy.elements().difference(pathElems).addClass("path-dimmed");

        const pathNodes = astar.path.filter("node");
        const labels = pathNodes.map((n: any) => n.data("label"));
        setSelectedPathNodes(labels);
      } else {
        const neighborhood = node.closedNeighborhood();
        neighborhood.addClass("path-highlight");
        node.addClass("selected-leaf");
        cy.elements().difference(neighborhood).addClass("path-dimmed");
        setSelectedPathNodes([node.data("label"), mainNode.data("label")]);
      }
    });

    cy.on("tap", (evt: any) => {
      if (evt.target === cy) {
        cy.elements().removeClass("path-highlight path-dimmed selected-leaf main-entity-target");
        setSelectedPathNodes(null);
      }
    });

    cyRef.current = cy;
    const observer = new ResizeObserver(() => {
      cy.resize();
      cy.fit(undefined, 30);
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      if (cyRef.current) {
        cyRef.current.destroy();
        cyRef.current = null;
      }
    };
  }, [data]);

  const clearSelection = () => {
    if (cyRef.current) {
      cyRef.current.elements().removeClass("path-highlight path-dimmed selected-leaf main-entity-target");
    }
    setSelectedPathNodes(null);
  };

  if (!data?.nodes?.length) {
    return (
      <div className="grid h-full place-content-center justify-items-center gap-3 bg-[#080e0b] px-5 text-center">
        <Network size={24} aria-hidden="true" className="text-[#28d782]" />
        <p className="font-semibold text-[#edf4ef]">No matching relationships to display</p>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-[#080e0b] relative overflow-hidden">
      {/* Background grid */}
      <div
        className="absolute inset-0 pointer-events-none z-0 "
        style={{
          backgroundImage:
            "linear-gradient(rgba(0,255,136,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(0,255,136,0.06) 1px, transparent 1px)",
          backgroundSize: "60px 60px",
        }}
      />

      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_rgba(0,255,136,0.04)_0%,_transparent_50%)] pointer-events-none z-0" />

      {/* Cytoscape mount point */}
      <div ref={containerRef} className="w-full h-full relative z-10" />

      {/* Interactive Path Trace Banner when a node/leaf is clicked */}
      {selectedPathNodes && selectedPathNodes.length > 0 && (
        <div className="absolute top-3 left-3 -translate-x-1/2 bg-[#101b14]/95 border border-[#28d782]/50 rounded-2xl px-4 py-2.5 z-30 shadow-[0_0_30px_rgba(0,255,136,0.3)] backdrop-blur-xl flex items-center space-x-3 max-w-[calc(100%-6rem)]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#28d782] bg-[#28d782]/20 px-2 py-0.5 rounded whitespace-nowrap">
            Selected path
          </span>
          <div className="flex items-center space-x-1.5 text-xs font-mono text-white overflow-x-auto py-0.5 scrollbar-none">
            {selectedPathNodes.map((label, idx) => (
              <React.Fragment key={idx}>
                {idx > 0 && <ArrowRight className="w-3.5 h-3.5 text-[#28d782] flex-shrink-0" />}
                <span
                  className={`px-2 py-0.5 rounded text-[11px] whitespace-nowrap ${
                    idx === 0
                      ? "bg-[#a4efba]/20 text-[#a4efba] border border-[#a4efba]/40 font-bold"
                      : idx === selectedPathNodes.length - 1
                      ? "bg-[#28d782]/20 text-[#28d782] border border-[#28d782]/40 font-bold"
                      : "bg-[#25372b] text-[#edf4ef] border border-[#314337]"
                  }`}
                >
                  {label}
                </span>
              </React.Fragment>
            ))}
          </div>
          <button
            onClick={clearSelection}
            className="p-1 hover:bg-[#25372b] text-[#afc3b4] hover:text-white rounded-lg transition-colors cursor-pointer"
            title="Reset Path Selection"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Neon Legend */}
      <div className="absolute bottom-3 left-3 bg-[#101b14]/90 border border-[#25372b] rounded-xl p-3 text-xs space-y-2 pointer-events-none z-20 backdrop-blur-md shadow-xl">
        <p className="text-[10px] text-[#28d782] font-semibold uppercase tracking-wider flex items-center space-x-1.5 mb-1">
          <span className="w-1.5 h-1.5 rounded-full bg-[#28d782]" />
          <span>{historical ? "Report counts by area" : "Case relationships"}</span>
        </p>
        {Object.entries(NODE_COLORS).filter(([type]) => data.nodes.some((node: { type: string }) => node.type === type)).map(([type, color]) => (
          <div key={type} className="flex items-center gap-2">
            <span
              className="w-3.5 h-3.5 rounded-full flex-shrink-0"
              style={{
                backgroundColor: color,
                boxShadow: `0 0 8px ${color}60`,
              }}
            />
            <span className="text-[#afc3b4] capitalize">
              {type.replace("_", " ")}
            </span>
          </div>
        ))}
      </div>

      {/* Stats Badge */}
      <div className="absolute top-3 right-4 bg-[#101b14]/90 border border-[#25372b] rounded-xl px-3 py-2 text-xs text-[#afc3b4] pointer-events-none z-20 font-mono space-y-0.5 backdrop-blur-md shadow-xl">
        <div className="flex items-center space-x-2">
          <span className="text-[#a2b7a8]">NODES</span>
          <span className="text-[#28d782] font-bold">{data.nodes.length}</span>
        </div>
        <div className="flex items-center space-x-2">
          <span className="text-[#a2b7a8]">EDGES</span>
          <span className="text-[#74ca96] font-bold">{data.edges?.length ?? 0}</span>
        </div>
      </div>
    </div>
  );
}
