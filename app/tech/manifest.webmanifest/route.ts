export function GET() {
  return Response.json({
    name: "NGC Tech",
    short_name: "NGC Tech",
    start_url: "/tech",
    display: "standalone",
    background_color: "#0c0e0a",
    theme_color: "#0c0e0a",
    description: "Private technician app for Neighborhood Golf Carts.",
  });
}
