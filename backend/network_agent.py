def build_historical_network_graph(rows, crime_group):
    """Link each reporting area to the matching FIR group with aggregate counts."""
    totals = {}
    for row in rows:
        area = row["reporting_area"]
        totals[area] = totals.get(area, 0) + row["count"]
    if not totals:
        return {"nodes": [], "edges": []}
    group_id = "historical:category"
    group_label = crime_group.title() if crime_group else "All crime groups"
    nodes = [{"id": group_id, "label": group_label, "type": "crime_group"}]
    edges = []
    for area, count in sorted(totals.items(), key=lambda item: (-item[1], item[0])):
        area_id = f"area:{area}"
        nodes.append({"id": area_id, "label": area, "type": "reporting_area"})
        edges.append({"source": group_id, "target": area_id, "label": f"{count:,} reports", "count": count})
    return {"nodes": nodes, "edges": edges, "target": group_id}
