import tree_sitter_javascript as tsjavascript
from tree_sitter import Language, Parser

lang = Language(tsjavascript.language())
parser = Parser(lang)

code = b"""
module.exports = function getAssetById() {};
exports.deleteAsset = async () => {};
const updateAsset = async function() {};
async function createAsset() {}
module.exports.getTickets = () => {};
"""

tree = parser.parse(code)

def print_tree(node, depth=0):
    print("  " * depth + f"{node.type}: {node.text.decode('utf8')[:20]}")
    for child in node.children:
        print_tree(child, depth + 1)

print_tree(tree.root_node)
