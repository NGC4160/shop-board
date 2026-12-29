export function GET() {
  return Response.json({
    name: "NGC Tech",
    short_name: "NGC Tech",
    start_url: "/tech",
    display: "standalone",
    background_color: "#f3f6fb",
    theme_color: "#182B6D",
    description: "Private technician app for Neighborhood Golf Carts.",
  });
}
