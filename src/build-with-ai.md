---
aside: false
sidebar: false
swag:
  related: false
---

<script setup>
import SwagLinkLine from "./components/SwagLinkLine.vue";
</script>

<SwagLanding>
    <template #title>Build with AI</template>
    <template #description>
        Run your shop, write extensions, and look up the docs from the AI tools you already use. Shopware speaks open standards like the Model Context Protocol (MCP) and Agent Skills, so one setup works with Claude, Codex, Cursor, and every other compatible client.
    </template>
    <template #ctas>
        <PageRef page="/docs/products/tools/mcp-server/getting-started.html" title="Connect your AI tool in four steps" sub="Create an integration, choose what the agent may do, and add your shop to your AI client." />
    </template>
    <template #exposed>
        <SwagLinkLine file="src/build-with-ai.md" />
        <SwagLandingCardList>
            <template #title>Pick your AI tool</template>
            <template #description>
                Connect your shop to the client you already work with. Each card leads to the setup steps for that client.
            </template>
            <template #cards>
                <PageRef page="/docs/products/tools/mcp-server/oauth.html#connect-claude-claude-ai">
                    <template #title>Claude</template>
                    <template #sub>Add your shop as a custom connector in claude.ai and sign in with your Administration user.</template>
                </PageRef>
                <PageRef page="/docs/products/tools/mcp-server/getting-started.html#claude-desktop-and-cursor">
                    <template #title>Claude Desktop</template>
                    <template #sub>Add the Shopware MCP server to your Claude Desktop configuration.</template>
                </PageRef>
                <PageRef page="/docs/products/tools/mcp-server/getting-started.html#claude-code">
                    <template #title>Claude Code</template>
                    <template #sub>Add the MCP server with one command and work on your shop from the terminal.</template>
                </PageRef>
                <PageRef page="/docs/products/tools/mcp-server/getting-started.html#codex">
                    <template #title>Codex</template>
                    <template #sub>Register the Shopware MCP server in your Codex configuration.</template>
                </PageRef>
                <PageRef page="/docs/products/tools/mcp-server/getting-started.html#claude-desktop-and-cursor">
                    <template #title>Cursor</template>
                    <template #sub>Add the MCP server for one project or for all your projects.</template>
                </PageRef>
                <PageRef page="/docs/products/tools/mcp-server/getting-started.html">
                    <template #title>Any MCP client</template>
                    <template #sub>Every client that supports MCP over HTTP can connect to your shop at <code>/api/_mcp</code>.</template>
                </PageRef>
            </template>
        </SwagLandingCardList>
        <SwagLandingCardList>
            <template #title>Run your shop with AI</template>
            <template #description>
                The Shopware MCP Server is part of Shopware since 6.7.11.0. Ask your agent things like "Find products with stock below five units" or "Raise the prices in the Accessories category by 5%. Show me a preview first."
            </template>
            <template #cards>
                <PageRef page="/docs/products/tools/mcp-server/">
                    <template #title>Shopware MCP Server</template>
                    <template #sub>Let agents read and change data in your shop. They only get the permissions you give them, and write tools can show a preview first.</template>
                </PageRef>
                <PageRef page="/docs/products/tools/mcp-server/store-api.html">
                    <template #title>Store API MCP</template>
                    <template #sub>Give shopping assistants the same view of a sales channel that a customer has.</template>
                </PageRef>
                <PageRef page="/docs/products/paas/shopware/fundamentals/mcp.html">
                    <template #title>Shopware PaaS Native</template>
                    <template #sub>Manage projects, builds, deployments, and snapshots of your PaaS Native environments from your agent.</template>
                </PageRef>
            </template>
        </SwagLandingCardList>
        <SwagLandingCardList>
            <template #title>Build extensions with AI</template>
            <template #description>

Teach your coding agent how Shopware works. Shopware CLI installs Shopware skills and MCP servers into Claude Code, Codex, and other agents:

```bash
shopware-cli ai list
shopware-cli ai add shopware-cli --agent claude-code
```

</template>
            <template #cards>
                <PageRef page="/docs/products/tools/cli/installation.html#ai-client-skill-recommendation">
                    <template #title>Shopware skills</template>
                    <template #sub>Skills for Shopware CLI, Docker projects, deployments, and Playwright acceptance tests.</template>
                </PageRef>
                <PageRef page="https://meteor.shopware.com/documentation/getting-started/agents">
                    <template #title>Meteor MCP server</template>
                    <template #sub>Help for building Administration UIs with the Meteor component library.</template>
                </PageRef>
                <PageRef page="https://developer.shopware.com/llms.txt">
                    <template #title>Docs for agents</template>
                    <template #sub>Point your agent to llms.txt, or load all pages at once with llms-full.txt.</template>
                </PageRef>
                <PageRef page="/docs/guides/plugins/plugins/mcp-server.html">
                    <template #title>Add MCP tools with a plugin</template>
                    <template #sub>Make your plugin's features available in every connected agent and in Shopware Copilot.</template>
                </PageRef>
                <PageRef page="/docs/guides/plugins/apps/mcp-server.html">
                    <template #title>Add MCP tools with an app</template>
                    <template #sub>Register MCP tools from your app.</template>
                </PageRef>
                <PageRef page="/docs/guides/plugins/plugins/storefront/templates/agentic-files.html">
                    <template #title>Make your shop readable for AI</template>
                    <template #sub>Serve llms.txt, agents.md, and an AI catalog for each sales channel.</template>
                </PageRef>
            </template>
        </SwagLandingCardList>
        <SwagLandingCardList>
            <template #title>Coming soon</template>
            <template #description>
                Ready-made plugins for Claude, ChatGPT, and other AI tools are on their way. Until then, everything above works with what Shopware offers today.
            </template>
        </SwagLandingCardList>
    </template>
</SwagLanding>
