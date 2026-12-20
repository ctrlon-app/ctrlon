const context = process.env.CONTEXT ?? "unknown";

if (context === "deploy-preview" || context === "branch-deploy") {
  console.log(`Skipping Netlify ${context}: CTRLON previews are validated through GitHub CI, not published as separate sites.`);
  process.exit(0);
}

console.log(`Netlify context ${context}: production build is allowed.`);
process.exit(1);
