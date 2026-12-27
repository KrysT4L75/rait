import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../background.js", import.meta.url), "utf8");

function loadExtension() {
    const menu = {};
    const events = {};
    const removed = [];
    const browser = {
        contextMenus: {
            create: props => Object.assign(menu, props),
            update: (id, props) => {
                assert.equal(id, menu.id);
                Object.assign(menu, props);
            },
            refresh: () => { menu.refreshed = menu.visible; },
            onShown: { addListener: fn => { events.show = fn; } },
            onHidden: { addListener: fn => { events.hide = fn; } },
            onClicked: { addListener: fn => { events.click = fn; } }
        },
        bookmarks: {
            get: async id => [{ type: id }],
            getChildren: async () => []
        },
        storage: { local: { get: async () => ({ options: ["keepPinnedTabs", "closeOtherTabs"] }) } },
        tabs: {
            query: async () => [{ id: 1 }, { id: 2 }],
            update: async id => ({ id }),
            remove: async ids => removed.push(...ids)
        }
    };
    runInNewContext(source, { browser });
    return { menu, events, bookmarks: browser.bookmarks, removed };
}

test("only a bookmark folder shows Replace All in Tabs", async () => {
    const { menu, events } = loadExtension();
    assert.equal(menu.visible, false);
    await events.show({ bookmarkId: "folder" });
    assert.equal(menu.refreshed, true);
    await events.hide();
    for (const bookmarkId of ["bookmark", "separator", undefined]) {
        await events.show({ bookmarkId });
        assert.equal(menu.visible, false);
        await events.hide();
    }
});

test("a late folder lookup cannot show the item in another menu", async () => {
    const { menu, events, bookmarks } = loadExtension();
    let resolve;
    bookmarks.get = () => new Promise(done => { resolve = done; });
    const pending = events.show({ bookmarkId: "old" });
    await events.hide();
    bookmarks.get = async () => [{ type: "bookmark" }];
    await events.show({ bookmarkId: "new" });
    resolve([{ type: "folder" }]);
    await pending;
    assert.equal(menu.visible, false);
});

test("a bookmark deleted during lookup leaves the item hidden", async () => {
    const { menu, events, bookmarks } = loadExtension();
    bookmarks.get = async () => { throw new Error("Bookmark not found"); };
    await events.show({ bookmarkId: "deleted" });
    assert.equal(menu.visible, false);
});

test("closeOtherTabs only runs when there is something to open", async () => {
    const { menu, events, bookmarks, removed } = loadExtension();
    await events.click({ menuItemId: menu.id, bookmarkId: "empty" });
    assert.deepEqual(removed, []);
    bookmarks.getChildren = async () => [{ url: "https://example.org/" }];
    await events.click({ menuItemId: menu.id, bookmarkId: "folder" });
    assert.deepEqual(removed, [2]);
});
