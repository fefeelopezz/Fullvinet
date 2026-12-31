import assert from "node:assert/strict";
import { test } from "node:test";
import { mapsUrl } from "./maps.ts";

test("acepta los links que comparte Google Maps", () => {
  for (const url of [
    "https://maps.app.goo.gl/AbC123",
    "https://goo.gl/maps/AbC123",
    "https://www.google.com/maps/place/Casa/@-34.6,-58.4,17z",
    "https://www.google.com.ar/maps?q=-34.6,-58.4",
    "https://maps.google.com/?q=-34.6,-58.4",
  ]) assert.equal(mapsUrl(url), url);
});

test("saca el link del texto compartido y lo pasa a https", () => {
  assert.equal(mapsUrl("Casa de Juan\nhttp://maps.app.goo.gl/AbC123"), "https://maps.app.goo.gl/AbC123");
});

test("rechaza lo que no es Google Maps", () => {
  for (const bad of ["", "Calle 123", "javascript:alert(1)", "https://google.com.evil.com/maps", "https://evilgoogle.com/maps", "https://www.google.com/search?q=maps", "https://user@www.google.com/maps"]) {
    assert.equal(mapsUrl(bad), null);
  }
});
