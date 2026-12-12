// Point d'entrée du banc de test : le vrai client SOAP de MedaCash, branché sur le remplaçant mobile.
export { FccSoapClient } from "../../client/src/core/soap-client";
export { setTransport, parseResponse, buildEnvelope, operations } from "../src/shims/soap";
