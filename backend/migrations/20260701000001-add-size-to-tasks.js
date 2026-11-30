'use strict';

module.exports = {
    async up(queryInterface, Sequelize) {
        const tableInfo = await queryInterface.describeTable('tasks');
        if (!tableInfo.size) {
            await queryInterface.addColumn('tasks', 'size', {
                type: Sequelize.STRING,
                allowNull: true,
                defaultValue: null,
            });
        }
    },

    async down(queryInterface) {
        await queryInterface.removeColumn('tasks', 'size');
    },
};
