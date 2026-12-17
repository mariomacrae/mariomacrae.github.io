// map.js: an OpenStreetMap map from MapLibre, laid over real terrain, with
// a Three.js marker drawn inside the map as one of its layers.

import * as THREE from "three";
import * as maplibregl from "maplibre-gl";

// The map: where it opens, and how. MapLibre takes longitude first.
const SUMMIT = [-125.0805, 49.6700];   // Nymph Falls, on the Puntledge River
const START_ZOOM = 15;
const TILT = 65;          // degrees from looking straight down
const TURN = -20;         // degrees from north
const LIFT = 1.5;         // terrain height x 1.5, for a better view
const TERRAIN_DETAIL = 11;
const TERRAIN_CREDIT = "&copy; <a href=\"https://mapterhorn.com/" +
    "attribution\">Mapterhorn</a>";
const map = new maplibregl.Map({
    container: "map",
    center: SUMMIT,
    zoom: START_ZOOM,
    pitch: TILT,
    bearing: TURN,
    maxPitch: 80,
    style: {
        version: 8,
        sources: {
            // The street map, as flat pictures laid over the terrain. The
            // credit line is a condition of using OpenStreetMap's tiles.
            osm: {
                type: "raster",
                tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
                tileSize: 256,
                maxzoom: 19,
                attribution: "&copy; <a href=\"https://www." +
                    "openstreetmap.org/copyright\">OpenStreetMap</a> " +
                    "contributors",
            },
            // The terrain: heights, stored as colours in picture tiles.
            // Zoom 11 is detailed enough for a mountain seen from a
            // distance, and closer zooms would load megabytes more.
            terrain: {
                type: "raster-dem",
                tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
                tileSize: 512,
                encoding: "terrarium",
                maxzoom: TERRAIN_DETAIL,
                attribution: TERRAIN_CREDIT,
            },
            // The same heights again, read a second way: as light and
            // shadow on the slopes. MapLibre asks for its own source here.
            hills: {
                type: "raster-dem",
                tiles: ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"],
                tileSize: 512,
                encoding: "terrarium",
                maxzoom: TERRAIN_DETAIL,
            },
        },
        layers: [
            { id: "osm", type: "raster", source: "osm" },
            {
                id: "shading",
                type: "hillshade",
                source: "hills",
                paint: { "hillshade-exaggeration": 0.6 },
            },
        ],
        terrain: { source: "terrain", exaggeration: LIFT },
    },
});

map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }));

// The marker, built in metres: a 3D thumbtack made of cylinders,
// 130 m tall in all. One colour change recolours the plastic part of the tack.

const MARKER_COLOUR = "#7a7a7a";
const material = new THREE.MeshStandardMaterial({
    color: MARKER_COLOUR,
    roughness: 0.4,
});
const topMaterial = new THREE.MeshStandardMaterial({
    color: "#009E15",
    roughness: 0.4,
});

const marker = new THREE.Group();   // make the group first

const pin = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0, 150, 32), material);
pin.position.set(0, 0, 0);
marker.add(pin);

const light = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 60, 32), topMaterial);
light.position.set(0, 100, 0);
marker.add(light);
const top = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 3, 32), topMaterial);
top.position.set(0, 130, 0);
marker.add(top);


// A visitor who asked the system for less motion gets a still marker.
const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// A custom layer: MapLibre calls onAdd once, then render on every frame,
// and Three.js draws into the map's own canvas.
const markerLayer = {
    id: "marker",
    type: "custom",
    renderingMode: "3d",

    onAdd(mapNow, gl) {
        this.camera = new THREE.Camera();
        this.scene = new THREE.Scene();
        // Three.js counts y as up; the map counts z as up. These two lines
        // turn the scene so the marker stands up out of the ground.
        this.scene.rotateX(Math.PI / 2);
        this.scene.scale.multiply(new THREE.Vector3(1, 1, -1));

        this.scene.add(marker);
        this.scene.add(new THREE.AmbientLight("#ffffff", 1.2));
        const sun = new THREE.DirectionalLight("#ffffff", 2.5);
        sun.position.set(50, 70, -30);
        this.scene.add(sun);

        this.renderer = new THREE.WebGLRenderer({
            canvas: mapNow.getCanvas(),
            context: gl,
            antialias: true,
        });
        this.renderer.autoClear = false;
    },

    render(gl, options) {
        if (!still) {
            marker.position.y = Math.sin(Date.now() * 0.002) * 15;
        }

        // Where the summit is on the map, and how high the terrain is
        // there, so the marker's point stands on the ground.
        const height = map.queryTerrainElevation(SUMMIT) || 0;
        const spot = maplibregl.MercatorCoordinate.fromLngLat(SUMMIT, height);
        const metre = spot.meterInMercatorCoordinateUnits();

        // MapLibre's camera, moved to the summit and scaled to metres.
        const mapCamera = new THREE.Matrix4().fromArray(
            options.defaultProjectionData.mainMatrix);
        const place = new THREE.Matrix4()
            .makeTranslation(spot.x, spot.y, spot.z)
            .scale(new THREE.Vector3(metre, -metre, metre));
        this.camera.projectionMatrix = mapCamera.multiply(place);

        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);

        // MapLibre draws only when something changes. Asking for the next
        // frame keeps the marker bobbing; a still marker does not ask.
        if (!still) {
            map.triggerRepaint();
        }
    },
};

map.on("load", () => {
    map.addLayer(markerLayer);
});
// The form: moves, zooms, tilts and turns the map, raises the terrain,
// and recolours and resizes the tack. Nothing is sent anywhere.
const form = document.querySelector("#controls");

form.addEventListener("submit", (event) => {
    event.preventDefault();

    // Read every input. A value is always text, so numbers go through Number().
    const place = document.querySelector("#place").value.split(",").map(Number);
    const zoom = Number(document.querySelector("#zoom").value);
    const tilt = Number(document.querySelector("#tilt").value);
    const turn = Number(document.querySelector("#turn").value);
    const lift = Number(document.querySelector("#lift").value);
    const colour = document.querySelector("#colour").value;
    const size = Number(document.querySelector("#size").value);

    // The map: one smooth flight to the new view, and the new terrain height.
    map.flyTo({ center: place, zoom: zoom, pitch: tilt, bearing: turn });
    map.setTerrain({ source: "terrain", exaggeration: lift });

    // The tack.
    topMaterial.color.set(colour);
    marker.scale.setScalar(size);
    map.triggerRepaint();
});
// Thumbtack created by hand, bobbing animation set by Claude. Claude also corrected various parts of this stylesheet.
