export function NdviLegend() {
  return (
    <div className="ndvi-legend" aria-label="NDVI color scale from low to high">
      <div className="ndvi-legend-scale" />
      <div className="ndvi-legend-labels">
        <span><strong>-0.1</strong> Low</span>
        <span>Medium</span>
        <span><strong>0.9</strong> High</span>
      </div>
    </div>
  );
}
