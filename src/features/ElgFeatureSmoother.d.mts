import type {ElgEyeFeatures} from "./ElgEyeTracker";
export class ElgFeatureSmoother {
 constructor(enabled?:boolean);
 reset():void;
 apply(v:ElgEyeFeatures):ElgEyeFeatures;
}
