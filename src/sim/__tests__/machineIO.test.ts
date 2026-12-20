import { describe, expect, it } from 'vitest';
import {
  CENTRAL_STAGING_PILE_ID,
  addMassToPort,
  createInitialFacilityWorld,
  hydrateFacilityWorld,
  removeMassFromPort,
  serializeFacilityWorld,
  setMachineLevel,
  transferMass,
} from '../ecs/facilityWorld';
import { stepMachines } from '../ecs/machineSystem';
import { createInitialState, dispatchAction, stepSimulation } from '../engine';

describe('Phase B: Facility ECS Core & Physical Machine I/O (B1-B4)', () => {
  it('initializes all 22 stations and central staging yard with atomic mass helpers', () => {
    const world = createInitialFacilityWorld();
    expect(Object.keys(world.machines)).toHaveLength(27);
    expect(world.stagingPiles[CENTRAL_STAGING_PILE_ID]).toBeDefined();

    const washer = world.machines.plastic_washer;
    setMachineLevel(washer, 1);
    expect(washer.status).toBe('IDLE');
    expect(washer.inbound.maxKg).toBe(60);

    const added = addMassToPort(washer.inbound, 'plastic_pet_dirty', 25);
    expect(added).toBe(25);
    expect(washer.inbound.usedKg).toBe(25);
    expect(washer.inbound.visualDirty).toBe(true);

    // Transfer to staging yard preserves mass exactly
    const staging = world.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer;
    const tx = transferMass(washer.inbound, staging, 'plastic_pet_dirty', 10);
    expect(tx.movedKg).toBe(10);
    expect(washer.inbound.usedKg).toBe(15);
    expect(staging.usedKg).toBe(10);

    // Runtime reservations reset to 0 on hydrate
    washer.inbound.reservedInKg = 12;
    washer.outbound.reservedOutKg = 8;
    const roundTripped = hydrateFacilityWorld(serializeFacilityWorld(world));
    expect(roundTripped.machines.plastic_washer.inbound.reservedInKg).toBe(0);
    expect(roundTripped.machines.plastic_washer.outbound.reservedOutKg).toBe(0);
    expect(roundTripped.machines.plastic_washer.inbound.usedKg).toBe(15);
    expect(roundTripped.stagingPiles[CENTRAL_STAGING_PILE_ID].buffer.usedKg).toBe(10);
  });

  it('runs the full 4-stage PET chain enforcing the 25 kg hydraulic baler batch threshold', () => {
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.plastic_washer, 1);
    setMachineLevel(world.machines.hydraulic_baler, 1);
    setMachineLevel(world.machines.plastic_shredder, 1);
    setMachineLevel(world.machines.plastic_extruder, 1);

    // Stage 1: Wash 30 kg dirty PET (6 batches * 5 kg -> 25.5 kg washed PET)
    addMassToPort(world.machines.plastic_washer.inbound, 'plastic_pet_dirty', 30);
    for (let i = 0; i < 6; i++) {
      stepMachines(world, 5);
    }
    expect(world.machines.plastic_washer.inbound.usedKg).toBeCloseTo(0, 5);
    expect(world.machines.plastic_washer.outbound.stacks.mat_pet_washed).toBeCloseTo(25.5, 5);

    // Stage 2A: Transfer only 10 kg to baler -> MUST remain IDLE (batch threshold 25 kg!)
    transferMass(
      world.machines.plastic_washer.outbound,
      world.machines.hydraulic_baler.inbound,
      'mat_pet_washed',
      10,
    );
    stepMachines(world, 6);
    expect(world.machines.hydraulic_baler.status).toBe('IDLE');
    expect(world.machines.hydraulic_baler.inbound.stacks.mat_pet_washed).toBeCloseTo(10, 5);
    expect(world.machines.hydraulic_baler.outbound.usedKg).toBe(0);

    // Top up to 25 kg -> baler starts and outputs 1 x 25 kg bale
    transferMass(
      world.machines.plastic_washer.outbound,
      world.machines.hydraulic_baler.inbound,
      'mat_pet_washed',
      15,
    );
    stepMachines(world, 6);
    expect(world.machines.hydraulic_baler.status).toBe('IDLE');
    expect(world.machines.hydraulic_baler.outbound.stacks.mat_pet_bale).toBeCloseTo(25, 5);

    // Stage 3: Move 25 kg bale to shredder -> 23.5 kg rPET flakes
    transferMass(
      world.machines.hydraulic_baler.outbound,
      world.machines.plastic_shredder.inbound,
      'mat_pet_bale',
      25,
    );
    stepMachines(world, 12);
    expect(world.machines.plastic_shredder.outbound.stacks.mat_pet_flakes).toBeCloseTo(23.5, 5);

    // Stage 4: Move 20 kg flakes to extruder -> 19 kg rPET pellets
    transferMass(
      world.machines.plastic_shredder.outbound,
      world.machines.plastic_extruder.inbound,
      'mat_pet_flakes',
      20,
    );
    stepMachines(world, 9);
    expect(world.machines.plastic_extruder.outbound.stacks.prod_pet_pellets).toBeCloseTo(19, 5);
    expect(world.machines.plastic_shredder.outbound.stacks.mat_pet_flakes).toBeCloseTo(3.5, 5);
  });

  it('transitions to OUTPUT_BLOCKED when outbound is full and recovers cleanly with zero mass loss', () => {
    const world = createInitialFacilityWorld();
    const washer = world.machines.plastic_washer;
    setMachineLevel(washer, 1);

    // Fill outbound pad to leave only 2 kg free (batch outputs 4.25 kg mat_pet_washed)
    addMassToPort(washer.outbound, 'mat_pet_washed', washer.outbound.maxKg - 2);
    addMassToPort(washer.inbound, 'plastic_pet_dirty', 5);

    const res = stepMachines(world, 5);
    expect(washer.status).toBe('OUTPUT_BLOCKED');
    expect(washer.pendingOutputs).toEqual([{ materialId: 'mat_pet_washed', kg: 4.25 }]);
    expect(res.events.some((e) => e.type === 'STATION_OUTPUT_BLOCKED')).toBe(true);

    // Subsequent tick while still blocked must not lose or duplicate mass
    stepMachines(world, 5);
    expect(washer.status).toBe('OUTPUT_BLOCKED');
    expect(washer.pendingOutputs[0].kg).toBeCloseTo(4.25, 5);

    // Pick up 10 kg from outbound -> next tick flushes pending 4.25 kg and returns to IDLE
    const removed = removeMassFromPort(washer.outbound, 'mat_pet_washed', 10);
    expect(removed).toBeCloseTo(10, 5);

    const recovery = stepMachines(world, 0.1);
    expect(washer.status).toBe('IDLE');
    expect(washer.pendingOutputs).toEqual([]);
    expect(washer.outbound.usedKg).toBeCloseTo(washer.outbound.maxKg - 2 - 10 + 4.25, 5);
    expect(recovery.events.some((e) => e.type === 'STATION_BATCH_COMPLETED')).toBe(true);
  });

  it('produces multi-output Organic BSF -> BSF Oil -> Biodiesel B100 + Glycerol', () => {
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.bsf_biopond, 1);
    setMachineLevel(world.machines.bsf_processor, 1);
    setMachineLevel(world.machines.biofuel_reactor, 1);

    // Feed 40 kg raw organic_veg (2 batches) -> 11.2 kg fresh larvae + 10 kg kasgot
    addMassToPort(world.machines.bsf_biopond.inbound, 'organic_veg', 40);
    stepMachines(world, 12);
    stepMachines(world, 12);
    expect(world.machines.bsf_biopond.outbound.stacks.mat_fresh_larvae).toBeCloseTo(11.2, 5);
    expect(world.machines.bsf_biopond.outbound.stacks.prod_kasgot).toBeCloseTo(10, 5);

    // Process 10 kg fresh larvae -> 4.3 kg dried maggot + 1.5 kg BSF oil
    transferMass(
      world.machines.bsf_biopond.outbound,
      world.machines.bsf_processor.inbound,
      'mat_fresh_larvae',
      10,
    );
    stepMachines(world, 7);
    expect(world.machines.bsf_processor.outbound.stacks.prod_dried_maggot).toBeCloseTo(4.3, 5);
    expect(world.machines.bsf_processor.outbound.stacks.mat_bsf_oil).toBeCloseTo(1.5, 5);

    // Accumulate 10 kg BSF oil & run biofuel reactor -> 9 kg biodiesel + 1 kg glycerol
    addMassToPort(world.machines.biofuel_reactor.inbound, 'mat_bsf_oil', 8.5);
    transferMass(
      world.machines.bsf_processor.outbound,
      world.machines.biofuel_reactor.inbound,
      'mat_bsf_oil',
      1.5,
    );
    stepMachines(world, 10);
    expect(world.machines.biofuel_reactor.outbound.stacks.prod_biodiesel).toBeCloseTo(9.0, 5);
    expect(world.machines.biofuel_reactor.outbound.stacks.prod_glycerol).toBeCloseTo(1.0, 5);
  });

  it('handles Group E B3 hazmat_medical incineration with municipal subsidy & env score delta', () => {
    const world = createInitialFacilityWorld();
    setMachineLevel(world.machines.rotary_incinerator, 1);

    addMassToPort(world.machines.rotary_incinerator.inbound, 'hazmat_medical', 10);
    const res = stepMachines(world, 10);
    expect(world.machines.rotary_incinerator.outbound.stacks.prod_inert_ash).toBeCloseTo(1.5, 5);
    expect(res.deltaRupiah).toBe(80_000);
    expect(res.deltaEnvironmentScore).toBe(3);
  });

  it('integrates station upgrades, deposits, mode switching, stepping, and offtaker sales via engine.ts', () => {
    let state = createInitialState();
    state = { ...state, rupiah: 100_000, environmentScore: 90 };

    const upRes = dispatchAction(state, { type: 'BUY_STATION_UPGRADE', stationId: 'rdf_thermal_press' });
    state = upRes.state;
    expect(state.facilityWorld?.stations.rdf_thermal_press?.level).toBe(1);
    expect(upRes.events.some((e) => e.type === 'UPGRADE_PURCHASED' && e.id === 'rdf_thermal_press')).toBe(true);

    const modeRes = dispatchAction(state, {
      type: 'SET_STATION_MODE',
      stationId: 'rdf_thermal_press',
      mode: 'paving',
    });
    state = modeRes.state;
    expect(state.facilityWorld?.stations.rdf_thermal_press?.activeMode).toBe('paving');

    const depRes = dispatchAction(state, {
      type: 'DEPOSIT_PORT',
      portId: 'rdf_thermal_press:in',
      materialId: 'mat_sachet_clean',
      kg: 10,
    });
    state = depRes.state;
    expect(depRes.events[0]).toMatchObject({ type: 'PORT_DEPOSITED', kg: 10 });

    const stepRes = stepSimulation(state, 7);
    state = stepRes.state;
    expect(stepRes.events.some((e) => e.type === 'STATION_BATCH_COMPLETED')).toBe(true);
    expect(state.facilityWorld?.stations.rdf_thermal_press?.outStacks?.prod_plastic_paving).toBeCloseTo(9.5, 5);

    const pickRes = dispatchAction(state, {
      type: 'PICKUP_PORT',
      portId: 'rdf_thermal_press:out',
      materialId: 'prod_plastic_paving',
      kg: 9.5,
    });
    state = pickRes.state;
    expect(pickRes.events[0]).toMatchObject({ type: 'PORT_PICKED_UP', kg: 9.5 });

    const rupiahBefore = state.rupiah;
    const sellRes = dispatchAction(state, {
      type: 'SELL_AT_OFFTAKER',
      materialId: 'prod_plastic_paving',
      kg: 9.5,
    });
    state = sellRes.state;
    expect(state.rupiah).toBeGreaterThan(rupiahBefore);
    expect(sellRes.events[0].type).toBe('OFFTAKER_SOLD');
  });

  it('supports autoSellOutput casual fallback on stations', () => {
    const world = createInitialFacilityWorld();
    const washer = world.machines.plastic_washer;
    setMachineLevel(washer, 1);
    washer.autoSellOutput = true;

    addMassToPort(washer.inbound, 'plastic_pet_dirty', 5);
    const res = stepMachines(world, 5);
    expect(washer.outbound.usedKg).toBe(0);
    expect(res.deltaRupiah).toBe(Math.round(4.25 * 6800));
  });
});
