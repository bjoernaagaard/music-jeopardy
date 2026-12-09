package web

import "embed"

// Assets holds the Vite-built HTML, CSS, and JS bundles for the projector, host, and phone UIs.
//
//go:embed all:dist
var Assets embed.FS
