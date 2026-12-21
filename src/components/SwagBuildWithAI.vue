<template>
  <div class="SwagBuildWithAI">
    <span class="h-label">Build with AI</span>
    <h2 class="h-homepage">Shopware in the AI tools you already use</h2>

    <div class="SwagBuildWithAI_grid">

      <a href="/build-with-ai.html" class="HomepageCard_item">
        <span class="HomepageCard_icon">
          <SwagIcon icon="sparkles" type="solid" />
        </span>
        <span class="HomepageCard_heading">
          Run your shop with AI
          <SwagIcon icon="long-arrow-right" type="solid" />
        </span>
        <p>Connect Claude, Codex, Cursor, or any MCP client to your shop through the Shopware MCP Server.</p>
      </a>

      <a href="/build-with-ai.html" class="HomepageCard_item">
        <span class="HomepageCard_icon">
          <SwagIcon icon="code" type="solid" />
        </span>
        <span class="HomepageCard_heading">
          Build extensions with AI
          <SwagIcon icon="long-arrow-right" type="solid" />
        </span>
        <p>Install Shopware skills into your coding agent with Shopware CLI and point it to our docs.</p>
      </a>

      <a href="/build-with-ai.html" class="HomepageCard_item">
        <span class="HomepageCard_icon">
          <SwagIcon icon="plug" type="solid" />
        </span>
        <span class="HomepageCard_heading">
          Extend the MCP server
          <SwagIcon icon="long-arrow-right" type="solid" />
        </span>
        <p>Add MCP tools to your plugin or app, so every connected agent and Shopware Copilot can use them.</p>
      </a>

    </div>
  </div>
</template>

<script setup lang="ts">
</script>

<style lang="scss">
.SwagBuildWithAI {
  &_grid {
    @apply grid gap-7 md:grid-cols-3;
  }
}
</style>
