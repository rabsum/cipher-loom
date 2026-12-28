# cipher-loom

Tactile daily substitution-cipher puzzle with live thread-weaving feedback, letter-frequency chart, and par-move scoring.

## Live demo

After publishing, the site is served from GitHub Pages (GitHub Actions source).

## Development

```bash
test -f index.html && grep -qi '<title>' index.html && grep -qi 'viewport' index.html && grep -qi 'width=device-width' index.html && for f in *.js; do node --check "$f" || exit 1; done
```

## License

MIT
