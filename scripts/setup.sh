#!/bin/bash

# Cursor IDE Setup Script for macOS/Linux
# Run from anywhere: ./scripts/setup.sh

set -e

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "================================================"
echo "  Cursor IDE Setup - macOS/Linux"
echo "================================================"
echo ""

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

print_success() {
    echo -e "${GREEN}OK: $1${NC}"
}

print_error() {
    echo -e "${RED}ERROR: $1${NC}"
}

print_info() {
    echo -e "${YELLOW}INFO: $1${NC}"
}

# nvm is commonly initialized by interactive shell profiles, which are not
# loaded when this script is launched directly from zsh or another shell.
if ! command -v node >/dev/null 2>&1; then
    NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
    if [ -s "$NVM_DIR/nvm.sh" ]; then
        # shellcheck disable=SC1090
        . "$NVM_DIR/nvm.sh"
        nvm use default >/dev/null 2>&1 || nvm use node >/dev/null 2>&1 || true
    fi
fi

if ! command -v node >/dev/null 2>&1; then
    print_error "Node.js is not available in PATH and no usable nvm installation was found."
    echo "Install Node.js 18 or higher, or initialize your Node version manager before running setup."
    exit 1
fi

NODE_VERSION=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null) || {
    print_error "Could not determine the Node.js version from $(command -v node)."
    exit 1
}
if [ "$NODE_VERSION" -lt 18 ]; then
    print_error "Node.js version must be 18 or higher. Current version: $(node -v)"
    exit 1
fi
print_success "Node.js $(node -v) detected"

if ! command -v npm &> /dev/null; then
    print_error "npm is not installed!"
    exit 1
fi
print_success "npm $(npm -v) detected"

if ! command -v git &> /dev/null; then
    print_error "git is not installed!"
    exit 1
fi
print_success "git $(git --version | awk '{print $3}') detected"

print_info "Cleaning old build artifacts..."
bash "$ROOT/scripts/clean.sh"

print_info "Installing npm dependencies..."
if npm ci; then
    print_success "Dependencies installed successfully"
elif npm install; then
    print_success "Dependencies installed successfully (fallback)"
else
    print_error "Failed to install dependencies"
    echo "Try running 'rm -rf node_modules package-lock.json && npm install'"
    exit 1
fi

print_info "Setting up Language Server Protocol (LSP) directory..."
mkdir -p lsp

echo ""
echo "================================================"
print_success "Cursor IDE setup completed successfully!"
echo "================================================"
echo ""
echo "Next steps:"
echo "  1. Run 'npm start' to launch Cursor IDE"
echo "  2. Add your AI keys in Settings (BYOK), or use Ollama locally"
echo ""
echo "For more information, see README.md"
echo ""
